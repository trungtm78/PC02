import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Prisma } from '@prisma/client';
import {
  buildCounterConfigForTest,
  buildSegmentsForTest,
  TEMPLATES_FOR_TEST,
} from '../../prisma/seed-document-numbers';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { takeTurnOnSharedRow } from '../common/testing/shared-row-turn';
import { DocumentNumbersService } from './document-numbers.service';

/**
 * The numbering year of every number begins on the day of ONE setting, `NAM_DANH_SO_BAT_DAU` (15/12 by the owner's
 * order of 16/12/2026; 01/01 = calendar year). On a real PostgreSQL, with the series exactly as the seed builds them,
 * and the migration and the two rollback scripts run as they are written.
 *
 * What only the database shows: the counter row of the new year, the guard against codes stored ahead of the counter
 * (which reads `petitions` for the year of the period), that changing the setting moves the NEXT number at once (no
 * cache), and that the way back and forward continue the counters instead of handing out a number twice.
 *
 * The setting row is shared by every suite: this one takes its turn on it and puts back what it found. Instants are
 * UTC; Vietnam is UTC+7. Only `Date` is faked: the driver's timers run for real.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

const SIXTEENTH = new Date('2026-12-15T20:00:00Z'); // 16/12/2026 03:00 in Vietnam
const LAST_MINUTE_OF_14TH = new Date('2026-12-14T16:59:00Z'); // 14/12/2026 23:59 in Vietnam
const KEY = 'NAM_DANH_SO_BAT_DAU';

const BACKEND = join(__dirname, '..', '..');
const sqlOf = (file: string) => readFileSync(join(BACKEND, file), 'utf8');
/** A counter config of the seed, as the JSON column takes it. */
const json = (config: object) => config as Prisma.InputJsonValue;

run(
  'the numbering year begins on the day of one setting, on PostgreSQL',
  () => {
    jest.setTimeout(60_000);
    let scratch: ScratchDatabase;
    const tag = `nam15-${randomUUID().slice(0, 8)}`;
    const id: Record<string, string> = {};
    const SERIES = ['PETITION', 'PHIEU_YEU_CAU'] as const;
    let found: { value: string; label: string } | null = null;

    const next = (series: string) =>
      scratch.db.$transaction(
        async (tx) =>
          (
            await new DocumentNumbersService(scratch.db as never).commitWithTx(
              series,
              { userId: id.user },
              tx,
            )
          ).number,
      );
    const counter = async (templateId: string, periodKey: string) =>
      (
        await scratch.db.documentNumberCounter.findUnique({
          where: { templateId_periodKey: { templateId, periodKey } },
        })
      )?.currentValue;
    const setting = (value: string | null) =>
      value === null
        ? scratch.db.systemSetting.deleteMany({ where: { key: KEY } })
        : scratch.db.systemSetting.upsert({
            where: { key: KEY },
            update: { value },
            create: { key: KEY, value, label: `${tag} setting` },
          });
    const at = (instant: Date) => jest.setSystemTime(instant);

    beforeAll(async () => {
      scratch = await openScratchDatabase(url!);
      const { db } = scratch;
      await takeTurnOnSharedRow(scratch.pg, 'numbering-year-start');
      found = await db.systemSetting.findUnique({
        where: { key: KEY },
        select: { value: true, label: true },
      });
      for (const series of SERIES) {
        const active = await db.documentNumberTemplate.count({
          where: { documentType: series, isActive: true },
        });
        if (active > 0)
          throw new Error(
            `the scratch database already has a ${series} series: this suite would not test its own`,
          );
      }
      const role = await db.role.create({ data: { name: `${tag}-r` } });
      id.user = (
        await db.user.create({
          data: { username: `${tag}-u`, passwordHash: 'x', roleId: role.id },
        })
      ).id;
      for (const series of SERIES) {
        const spec = TEMPLATES_FOR_TEST.find((t) => t.documentType === series);
        if (!spec) throw new Error(`the seed declares no ${series} series`);
        id[series] = (
          await db.documentNumberTemplate.create({
            data: {
              name: `${tag} ${spec.name}`,
              documentType: spec.documentType,
              separator: spec.separator,
              inputMode: spec.inputMode,
              createdById: id.user,
              segments: buildSegmentsForTest(spec),
              counterConfig: json(buildCounterConfigForTest(spec, undefined)),
            },
          })
        ).id;
      }
      // Production on 16/12/2026: petitions of 2026 reach 14984, 2026-1 exists, two slips of 2026 were issued.
      await db.documentNumberCounter.createMany({
        data: [
          { templateId: id.PETITION, periodKey: '2026', currentValue: 14984 },
          { templateId: id.PHIEU_YEU_CAU, periodKey: '2026', currentValue: 2 },
        ],
      });
      await db.petition.createMany({
        data: ['2026-1', '2026-14984'].map((stt) => ({
          stt,
          receivedDate: new Date('2026-12-15T00:00:00Z'),
          senderName: `${tag} sender`,
        })),
      });
      await setting('15/12');
      jest.useFakeTimers({
        doNotFake: [
          'nextTick',
          'setImmediate',
          'clearImmediate',
          'setInterval',
          'clearInterval',
          'setTimeout',
          'clearTimeout',
          'queueMicrotask',
          'hrtime',
          'performance',
        ],
      });
    });

    afterAll(async () => {
      jest.useRealTimers();
      if (!scratch) return;
      const { db } = scratch;
      const templateIds = SERIES.map((series) => id[series]).filter(Boolean);
      await db.petition.deleteMany({ where: { senderName: `${tag} sender` } });
      await db.documentNumberLog.deleteMany({
        where: { templateId: { in: templateIds } },
      });
      await db.documentNumberCounter.deleteMany({
        where: { templateId: { in: templateIds } },
      });
      await db.documentNumberTemplate.deleteMany({
        where: { id: { in: templateIds } },
      });
      await db.user.deleteMany({ where: { username: { startsWith: tag } } });
      await db.role.deleteMany({ where: { name: { startsWith: tag } } });
      // Put back what this suite found on the shared row.
      await db.systemSetting.deleteMany({ where: { key: KEY } });
      if (found)
        await db.systemSetting.create({
          data: { key: KEY, value: found.value, label: found.label },
        });
      await scratch.close();
    });

    it('with 15/12, the last minute of 14/12/2026 still counts in 2026, after the largest petition stored', async () => {
      at(LAST_MINUTE_OF_14TH);
      expect(await next('PETITION')).toBe('2026-14985');
    });

    it('with 15/12, on 16/12/2026 the petitions open 2027 at 1: no 2026 number is given again', async () => {
      at(SIXTEENTH);
      expect(await next('PETITION')).toBe('2027-1');
      expect(await next('PETITION')).toBe('2027-2');
      expect(await counter(id.PETITION, '2027')).toBe(2);
      expect(await counter(id.PETITION, '2026')).toBe(14985);
    });

    it('with 15/12, on 16/12/2026 a request slip opens 2027 at 0001', async () => {
      at(SIXTEENTH);
      expect(await next('PHIEU_YEU_CAU')).toBe('0001/PYC-PC02-Đ1');
    });

    it('a 2027 petition stored ahead of the counter is not numbered again: the next one follows it', async () => {
      at(SIXTEENTH);
      await scratch.db.petition.create({
        data: {
          stt: '2027-7',
          receivedDate: new Date('2026-12-16T00:00:00Z'),
          senderName: `${tag} sender`,
        },
      });
      expect(await next('PETITION')).toBe('2027-8');
    });

    it('1 January 2027 does not start the numbering again', async () => {
      at(new Date('2026-12-31T17:30:00Z')); // 01/01/2027 00:30 in Vietnam
      expect(await next('PETITION')).toBe('2027-9');
    });

    it('setting 01/01 moves the very next number back to the calendar year (no cache), continuing 2026', async () => {
      at(SIXTEENTH);
      await setting('01/01');
      expect(await next('PETITION')).toBe('2026-14986');
      expect(await next('PHIEU_YEU_CAU')).toBe('0003/PYC-PC02-Đ1');
      await setting('15/12');
      expect(await next('PETITION')).toBe('2027-10');
    });

    it('a yearStartsOn left on the template is not read: the setting decides', async () => {
      at(SIXTEENTH);
      const spec = TEMPLATES_FOR_TEST.find(
        (t) => t.documentType === 'PETITION',
      )!;
      await scratch.db.documentNumberTemplate.update({
        where: { id: id.PETITION },
        data: {
          counterConfig: json(
            buildCounterConfigForTest(spec, { month: 12, day: 15 }),
          ),
        },
      });
      await setting('01/01');
      expect(await next('PETITION')).toBe('2026-14987');
      await setting('15/12');
    });

    it('without the setting row the numbers follow the calendar year', async () => {
      at(SIXTEENTH);
      await setting(null);
      expect(await next('PETITION')).toBe('2026-14988');
      await setting('15/12');
    });

    it('the way back and forward scripts, run as written, move the next number at once', async () => {
      at(SIXTEENTH);
      await scratch.pg.query(
        sqlOf('scripts/rollback/numbering-year-15-12-down.sql'),
      );
      expect(
        (await scratch.db.systemSetting.findUnique({ where: { key: KEY } }))
          ?.value,
      ).toBe('01/01');
      expect(await next('PETITION')).toBe('2026-14989');
      await scratch.pg.query(
        sqlOf('scripts/rollback/numbering-year-15-12-up.sql'),
      );
      expect(
        (await scratch.db.systemSetting.findUnique({ where: { key: KEY } }))
          ?.value,
      ).toBe('15/12');
      expect(await next('PETITION')).toBe('2027-11');
    });

    it('the migration carries 15/12 over when the templates carry the key, 01/01 when not, and keeps a row', async () => {
      const migration = sqlOf(
        'prisma/migrations/20261216200000_numbering_year_start_setting/migration.sql',
      );
      const value = async () =>
        (await scratch.db.systemSetting.findUnique({ where: { key: KEY } }))
          ?.value;

      await setting('03/03');
      await scratch.pg.query(migration);
      expect(await value()).toBe('03/03'); // an existing row is kept

      await setting(null);
      await scratch.pg.query(
        sqlOf('scripts/rollback/numbering-year-15-12-up.sql'),
      ); // templates carry the key
      await scratch.db.systemSetting.deleteMany({ where: { key: KEY } });
      await scratch.pg.query(migration);
      expect(await value()).toBe('15/12');

      await scratch.pg.query(
        sqlOf('scripts/rollback/numbering-year-15-12-down.sql'),
      ); // no template carries it
      await scratch.db.systemSetting.deleteMany({ where: { key: KEY } });
      await scratch.pg.query(migration);
      expect(await value()).toBe('01/01');
    });

    it('the cleanup migration takes the old key off the templates and leaves the setting and the numbers alone', async () => {
      at(SIXTEENTH);
      await setting('15/12');
      await scratch.pg.query(
        sqlOf('scripts/rollback/numbering-year-15-12-up.sql'),
      ); // templates carry the key again
      const before = await next('PETITION');
      await scratch.pg.query(
        sqlOf(
          'prisma/migrations/20261216300000_drop_template_year_starts_on/migration.sql',
        ),
      );
      await scratch.pg.query(
        sqlOf(
          'prisma/migrations/20261216300000_drop_template_year_starts_on/migration.sql',
        ),
      ); // idempotent
      const left = await scratch.pg.query(
        `SELECT count(*)::int AS n FROM document_number_templates WHERE "counterConfig"::jsonb ? 'yearStartsOn'`,
      );
      expect((left.rows[0] as { n: number }).n).toBe(0);
      expect(
        (await scratch.db.systemSetting.findUnique({ where: { key: KEY } }))
          ?.value,
      ).toBe('15/12');
      const [year, number] = before.split('-').map(Number);
      expect(await next('PETITION')).toBe(`${year}-${number + 1}`);
    });

    it('a fresh installation (no template yet) gets 15/12; an existing one keeps what it has', async () => {
      const fresh = sqlOf(
        'prisma/migrations/20261216400000_numbering_year_fresh_install_default/migration.sql',
      );
      const value = async (client: {
        query: (q: string) => Promise<{ rows: unknown[] }>;
      }) =>
        (
          (
            await client.query(
              `SELECT value FROM system_settings WHERE key = '${KEY}'`,
            )
          ).rows[0] as { value: string }
        ).value;

      // This database has templates (the ones of this suite): a 01/01 stays 01/01, a rolled-back installation.
      await setting('01/01');
      await scratch.pg.query(fresh);
      expect(await value(scratch.pg)).toBe('01/01');

      // Inside a transaction that is rolled back: the state of a database whose migrations just ran, no template yet.
      await scratch.pg.query('BEGIN');
      try {
        await scratch.pg.query('DELETE FROM document_number_templates');
        await scratch.pg.query(fresh);
        expect(await value(scratch.pg)).toBe('15/12');
        await scratch.pg.query(fresh); // idempotent
        expect(await value(scratch.pg)).toBe('15/12');
      } finally {
        await scratch.pg.query('ROLLBACK');
      }
      expect(await value(scratch.pg)).toBe('01/01');
      await setting('15/12');
    });
  },
);
