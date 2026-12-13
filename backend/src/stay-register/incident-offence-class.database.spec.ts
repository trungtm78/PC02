import { randomUUID } from 'node:crypto';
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

run('the gravity class and the offence date of an incident, on PostgreSQL', () => {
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
    incidents.update(id, (await throughPipe(body)) as UpdateIncidentDto, officerId, {
      ipAddress: '10.0.0.7',
      userAgent: 'jest',
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
    const role = await db.role.create({ data: { name: `${tag}-officer` } });
    officerId = (
      await db.user.create({
        data: { username: `${tag}-officer`, passwordHash: 'x', roleId: role.id },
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
    await expect(throughPipe({ capDoToiPham: 'KHONG_CO' })).rejects.toBeDefined();
    await expect(throughPipe({ ngayXayRa: '2026-02-31' })).rejects.toBeDefined();
    await expect(throughPipe({ capDoToiPham: '' })).rejects.toBeDefined();
    await expect(
      throughPipe({ capDoToiPham: 'NGHIEM_TRONG', ngayXayRa: '2018-03-08' }),
    ).resolves.toBeDefined();
  });

  it('refuses an offence date after the receipt date, with the register code, and leaves the row as it was', async () => {
    const id = await make({ ngayTiepNhanNguonTin: new Date('2026-02-02') });

    await expect(edit(id, { ngayXayRa: '2026-02-03' })).rejects.toMatchObject({
      response: { code: 'STAY_OCCURRED_AFTER_RECEIPT' },
    });
    expect((await stored(id)).ngayXayRa).toBeNull();

    await edit(id, { ngayXayRa: '2026-02-02' });
    expect(
      (await stored(id)).ngayXayRa?.toISOString().slice(0, 10),
    ).toBe('2026-02-02');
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
});
