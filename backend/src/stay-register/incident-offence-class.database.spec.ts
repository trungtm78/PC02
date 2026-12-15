import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ValidationPipe } from '@nestjs/common';
import { IncidentStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { CaseChildAccessService } from '../case-child-access/case-child-access.service';
import { CaseGovernanceService } from '../cases/governance/case-governance.service';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DeadlineRulesService } from '../deadline-rules/deadline-rules.service';
import { QueryIncidentsDto } from '../incidents/dto/query-incidents.dto';
import { UpdateIncidentDto } from '../incidents/dto/update-incident.dto';
import { IncidentsService } from '../incidents/incidents.service';

/**
 * AC-26 and BR-22 on a real PostgreSQL: the gravity class ("Phân loại tội phạm") and the offence date of an incident
 * are accepted by the pipe the requests go through, written by `update`, cleared by `null`, read back as the form
 * shows them, and the list filters by the class. The columns are the ones the limitation period of the register starts
 * from (BR-08), so what is stored here is what the register will read.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

/** The global pipe of `main.ts`, as configured there: what a request body has to pass before the service. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const throughPipe = (body: Record<string, unknown>) =>
  pipe.transform(body, { type: 'body', metatype: UpdateIncidentDto });
const queryThroughPipe = (query: Record<string, unknown>) =>
  pipe.transform(query, { type: 'query', metatype: QueryIncidentsDto });

run(
  'the gravity class and the offence date of an incident, on PostgreSQL',
  () => {
    jest.setTimeout(120_000);
    let scratch: ScratchDatabase;
    let incidents: IncidentsService;
    const tag = `ioc-${randomUUID().slice(0, 8)}`;
    let officerId: string;
    let n = 0;

    const make = async (over: Record<string, unknown> = {}) => {
      n += 1;
      return (
        await scratch.db.incident.create({
          data: {
            code: `${tag}-${n}`,
            name: `${tag} incident ${n}`,
            status: IncidentStatus.TIEP_NHAN,
            createdById: officerId,
            ngayDeXuat: new Date(),
            ...over,
          } as never,
        })
      ).id;
    };
    const stored = (id: string) =>
      scratch.db.incident.findUniqueOrThrow({ where: { id } });
    const edit = async (id: string, body: Record<string, unknown>) =>
      incidents.update(
        id,
        (await throughPipe(body)) as UpdateIncidentDto,
        officerId,
        {
          ipAddress: '10.0.0.7',
          userAgent: 'jest',
        },
      );

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      const { db } = scratch;
      const role = await db.role.create({ data: { name: `${tag}-officer` } });
      officerId = (
        await db.user.create({
          data: {
            username: `${tag}-officer`,
            passwordHash: 'x',
            roleId: role.id,
          },
        })
      ).id;
      const audit = new AuditService(db as never);
      const settings = {
        getNumericValue: (_key: string, fallback: number) =>
          Promise.resolve(fallback),
        getKyThongKe: () =>
          Promise.resolve({
            ky: 'TAT_CA',
            truong: 'NGAY_TIEP_NHAN',
            tuNgay: null,
            denNgay: null,
          }),
      };
      incidents = new IncidentsService(
        db as never,
        audit,
        settings as never,
        new DeadlineRulesService(db as never, audit, {} as never),
        {} as never,
        { emit: () => false } as never,
        {} as never,
        new CaseChildAccessService(
          db as never,
          new CaseGovernanceService(db as never),
        ),
      );
    });

    afterAll(async () => {
      // A failed beforeAll may have left nothing to clean; the original error is the one to show.
      if (!scratch) return;
      const { db } = scratch;
      try {
        // Every delete is scoped by the tag of this suite, never by an id that may not exist.
        const mine = (
          await db.incident.findMany({
            where: { code: { startsWith: tag } },
            select: { id: true },
          })
        ).map((row) => row.id);
        await db.auditLog.deleteMany({
          where: {
            OR: [{ userId: officerId }, { subjectId: { in: mine } }],
          },
        });
        await db.incident.deleteMany({ where: { id: { in: mine } } });
        await db.user.deleteMany({ where: { username: { startsWith: tag } } });
        await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      } finally {
        await scratch.close();
      }
    });

    it('writes both columns, and reads the class and the day back as the form shows them', async () => {
      const id = await make();

      await edit(id, {
        capDoToiPham: 'DAC_BIET_NGHIEM_TRONG',
        ngayXayRa: '2018-03-08',
      });

      const row = await stored(id);
      expect(row.capDoToiPham).toBe('DAC_BIET_NGHIEM_TRONG');
      expect(row.ngayXayRa?.toISOString().slice(0, 10)).toBe('2018-03-08');
      const read = await incidents.getById(id, null);
      expect(read.data).toMatchObject({
        capDoToiPham: 'DAC_BIET_NGHIEM_TRONG',
      });
    });

    it('an empty cell sent as null clears the column; a key that is not sent leaves it as it is', async () => {
      const id = await make({
        capDoToiPham: 'NGHIEM_TRONG',
        ngayXayRa: new Date('2018-03-08'),
      });

      await edit(id, { name: `${tag} renamed` });
      expect((await stored(id)).capDoToiPham).toBe('NGHIEM_TRONG');

      await edit(id, { capDoToiPham: null, ngayXayRa: null });
      const row = await stored(id);
      expect(row.capDoToiPham).toBeNull();
      expect(row.ngayXayRa).toBeNull();
    });

    it('the pipe refuses a value that is not one of the four levels and a day that is not a day', async () => {
      await expect(
        throughPipe({ capDoToiPham: 'KHONG_CO' }),
      ).rejects.toBeDefined();
      await expect(
        throughPipe({ ngayXayRa: '2026-02-31' }),
      ).rejects.toBeDefined();
      await expect(throughPipe({ capDoToiPham: '' })).rejects.toBeDefined();
      await expect(
        throughPipe({ capDoToiPham: 'NGHIEM_TRONG', ngayXayRa: '2018-03-08' }),
      ).resolves.toBeDefined();
    });

    it('refuses an offence date after the receipt date, with the register code, and leaves the row as it was', async () => {
      const id = await make({ ngayTiepNhanNguonTin: new Date('2026-02-02') });

      await expect(edit(id, { ngayXayRa: '2026-02-03' })).rejects.toMatchObject(
        {
          response: { code: 'STAY_OCCURRED_AFTER_RECEIPT' },
        },
      );
      expect((await stored(id)).ngayXayRa).toBeNull();

      await edit(id, { ngayXayRa: '2026-02-02' });
      expect((await stored(id)).ngayXayRa?.toISOString().slice(0, 10)).toBe(
        '2026-02-02',
      );
    });

    it('the list filters by the class: only incidents of that class, and each row carries the class and the date', async () => {
      const heavy = await make({
        capDoToiPham: 'DAC_BIET_NGHIEM_TRONG',
        ngayXayRa: new Date('2018-03-08'),
      });
      const light = await make({ capDoToiPham: 'IT_NGHIEM_TRONG' });
      const none = await make();

      const answer = await incidents.getList(
        (await queryThroughPipe({
          capDoToiPham: 'DAC_BIET_NGHIEM_TRONG',
          limit: '100',
        })) as QueryIncidentsDto,
        null,
      );

      const ids = answer.data.map((row) => row.id);
      expect(ids).toContain(heavy);
      expect(ids).not.toContain(light);
      expect(ids).not.toContain(none);
      for (const row of answer.data) {
        expect(row.capDoToiPham).toBe('DAC_BIET_NGHIEM_TRONG');
      }
      expect(
        answer.data.find((row) => row.id === heavy)?.ngayXayRa?.toISOString(),
      ).toBe(new Date('2018-03-08').toISOString());
    });

    /**
     * The body the form really sends: `buildIncidentPayload` puts EVERY date on EVERY save, empty ones as null. "Sent" is
     * therefore not "changed": only a date that differs from the stored one is judged.
     */
    const formBody = (over: Record<string, unknown>) => ({
      name: `${tag} saved from the form`,
      toDate: null,
      deadline: null,
      ngayDeXuat: '2026-01-15',
      ngayTiepNhanNguonTin: null,
      ngayXayRa: null,
      capDoToiPham: null,
      loaiDonVu: null,
      ngayVietDon: null,
      ngayCapCccd: null,
      ...over,
    });

    it('a save from the form of a row whose stored pair is already out of order succeeds when no date changes', async () => {
      const id = await make({
        ngayXayRa: new Date('2026-03-01T00:00:00Z'),
        ngayTiepNhanNguonTin: new Date('2026-02-02T00:00:00Z'),
      });

      await edit(
        id,
        formBody({
          ngayXayRa: '2026-03-01',
          ngayTiepNhanNguonTin: '2026-02-02',
          name: `${tag} renamed from the form`,
        }),
      );

      const row = await stored(id);
      expect(row.name).toBe(`${tag} renamed from the form`);
      expect(row.ngayXayRa?.toISOString().slice(0, 10)).toBe('2026-03-01');
    });

    it('the same save is refused when the date really changes into an invalid pair, and nothing is written', async () => {
      const id = await make({
        ngayXayRa: new Date('2026-01-20T00:00:00Z'),
        ngayTiepNhanNguonTin: new Date('2026-02-02T00:00:00Z'),
      });

      await expect(
        edit(
          id,
          formBody({
            ngayXayRa: '2026-03-01',
            ngayTiepNhanNguonTin: '2026-02-02',
            name: `${tag} must not be written`,
          }),
        ),
      ).rejects.toMatchObject({
        response: { code: 'STAY_OCCURRED_AFTER_RECEIPT' },
      });
      const row = await stored(id);
      expect(row.name).not.toBe(`${tag} must not be written`);
      expect(row.ngayXayRa?.toISOString().slice(0, 10)).toBe('2026-01-20');
    });

    it('an offence date in the future is refused with its own code when there is no receipt date', async () => {
      const id = await make();

      await expect(
        edit(id, formBody({ ngayXayRa: '2999-01-01' })),
      ).rejects.toMatchObject({
        response: { code: 'STAY_OCCURRED_IN_FUTURE' },
      });
      expect((await stored(id)).ngayXayRa).toBeNull();
    });

    it('an offence date after the detection date is refused with its code; the same Vietnamese day is not, whatever time of day the legacy import stored', async () => {
      const id = await make({ toDate: new Date('2026-06-01T17:00:00Z') });

      await expect(
        edit(id, formBody({ toDate: '2026-06-02', ngayXayRa: '2026-06-03' })),
      ).rejects.toMatchObject({
        response: { code: 'STAY_OCCURRED_AFTER_DETECTED' },
      });
      // 17:00 UTC on 1 June is midnight on 2 June in Việt Nam: the same day as the typed 2 June.
      await edit(
        id,
        formBody({ toDate: '2026-06-02', ngayXayRa: '2026-06-02' }),
      );
      expect((await stored(id)).ngayXayRa?.toISOString().slice(0, 10)).toBe(
        '2026-06-02',
      );
    });

    /**
     * The migration that copies the older `fromDate` into `ngayXayRa`. Run on this suite's rows only (the statement gets
     * one more condition), twice: the second run must change nothing.
     */
    it('the backfill copies fromDate into ngayXayRa only where ngayXayRa is empty, and a second run changes nothing', async () => {
      const file = path.join(
        __dirname,
        '../../prisma/migrations/20261213110000_incident_offence_date_backfill/migration.sql',
      );
      const statement = fs
        .readFileSync(file, 'utf8')
        .split(String.fromCharCode(10))
        .filter((line) => !line.trim().startsWith('--'))
        .join(String.fromCharCode(10))
        .trim()
        .replace(/;$/, '');
      expect(statement).toMatch(
        /WHERE\s+"ngayXayRa" IS NULL\s+AND\s+"fromDate" IS NOT NULL/,
      );
      const scoped = `${statement} AND "code" LIKE '${tag}-%'`;
      const onlyFrom = await make({
        fromDate: new Date('2018-03-08T00:00:00Z'),
      });
      const both = await make({
        fromDate: new Date('2018-03-08T00:00:00Z'),
        ngayXayRa: new Date('2020-05-05T00:00:00Z'),
      });
      const neither = await make();

      expect(await scratch.db.$executeRawUnsafe(scoped)).toBe(1);
      expect(await scratch.db.$executeRawUnsafe(scoped)).toBe(0);

      expect(
        (await stored(onlyFrom)).ngayXayRa?.toISOString().slice(0, 10),
      ).toBe('2018-03-08');
      expect((await stored(both)).ngayXayRa?.toISOString().slice(0, 10)).toBe(
        '2020-05-05',
      );
      expect((await stored(neither)).ngayXayRa).toBeNull();
      expect(
        (await stored(onlyFrom)).fromDate?.toISOString().slice(0, 10),
      ).toBe('2018-03-08');
    });
  },
);
