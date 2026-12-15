import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildCounterConfigForTest,
  buildSegmentsForTest,
  NUMBERING_YEAR_STARTS_ON,
  TEMPLATES_FOR_TEST,
} from '../../prisma/seed-document-numbers';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { DocumentNumbersService } from './document-numbers.service';

/**
 * HOTFIX 16/12/2026: the numbering year of the unit begins on 15 December, so from 15/12/2026 every series counts in
 * 2027 again from 1 (owner's order). On a real PostgreSQL, with the series exactly as the seed builds them and the
 * statements exactly as the migration and the two rollback scripts hold them.
 *
 * What only the database shows: the counter row of the new year, the guard against codes stored ahead of the counter
 * (which reads `petitions` for the year of the period), and that the way back and the way forward continue the
 * counters instead of handing out a number twice.
 *
 * Instants are UTC; Vietnam is UTC+7. Only `Date` is faked: the driver's timers run for real.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

const SIXTEENTH = new Date('2026-12-15T20:00:00Z'); // 16/12/2026 03:00 in Vietnam
const LAST_MINUTE_OF_14TH = new Date('2026-12-14T16:59:00Z'); // 14/12/2026 23:59 in Vietnam

const BACKEND = join(__dirname, '..', '..');
/** A counter config of the seed, as the JSON column takes it. */
const json = (config: object) => config as Prisma.InputJsonValue;
/** The UPDATE of a script or migration, limited to the templates of this suite (the database is shared). */
const ownStatement = (file: string, ids: string[]) => {
  const sql = readFileSync(join(BACKEND, file), 'utf8')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
  const update = sql.slice(0, sql.indexOf(';'));
  if (!/^\s*UPDATE "document_number_templates"/.test(update))
    throw new Error(`no UPDATE found in ${file}`);
  return `${update} AND "id" IN (${ids.map((id) => `'${id}'`).join(', ')})`;
};

run('the numbering year that begins on 15 December, on PostgreSQL', () => {
  jest.setTimeout(60_000);
  let scratch: ScratchDatabase;
  const tag = `nam15-${randomUUID().slice(0, 8)}`;
  const id: Record<string, string> = {};
  const SERIES = ['PETITION', 'PHIEU_YEU_CAU'] as const;

  const numbers = () => new DocumentNumbersService(scratch.db as never);
  const next = (series: string) =>
    scratch.db.$transaction(
      async (tx) =>
        (await numbers().commitWithTx(series, { userId: id.user }, tx)).number,
    );
  const counter = async (templateId: string, periodKey: string) =>
    (
      await scratch.db.documentNumberCounter.findUnique({
        where: { templateId_periodKey: { templateId, periodKey } },
      })
    )?.currentValue;
  const at = (instant: Date) => jest.setSystemTime(instant);

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const { db } = scratch;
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
            counterConfig: json(
              buildCounterConfigForTest(spec, NUMBERING_YEAR_STARTS_ON),
            ),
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
        stt: `${stt}`,
        receivedDate: new Date('2026-12-15T00:00:00Z'),
        senderName: `${tag} sender`,
      })),
    });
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
    await scratch.close();
  });

  it('the last minute of 14/12/2026 still counts in 2026, after the largest petition stored', async () => {
    at(LAST_MINUTE_OF_14TH);
    expect(await next('PETITION')).toBe('2026-14985');
  });

  it('on 16/12/2026 the petitions open 2027 at 1: no 2026 number is given again', async () => {
    at(SIXTEENTH);
    expect(await next('PETITION')).toBe('2027-1');
    expect(await next('PETITION')).toBe('2027-2');
    expect(await counter(id.PETITION, '2027')).toBe(2);
    expect(await counter(id.PETITION, '2026')).toBe(14985);
  });

  it('on 16/12/2026 a request slip opens 2027 at 0001', async () => {
    at(SIXTEENTH);
    expect(await next('PHIEU_YEU_CAU')).toBe('0001/PYC-PC02-Đ1');
    expect(await counter(id.PHIEU_YEU_CAU, '2027')).toBe(1);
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

  it('the way back (down script) puts the numbers on the calendar year at once, continuing 2026', async () => {
    at(SIXTEENTH);
    await scratch.pg.query(
      ownStatement('scripts/rollback/numbering-year-15-12-down.sql', [
        id.PETITION,
        id.PHIEU_YEU_CAU,
      ]),
    );
    expect(await next('PETITION')).toBe('2026-14986');
    expect(await next('PHIEU_YEU_CAU')).toBe('0003/PYC-PC02-Đ1');
  });

  it('the way forward (up script) continues 2027 where it stopped', async () => {
    at(SIXTEENTH);
    await scratch.pg.query(
      ownStatement('scripts/rollback/numbering-year-15-12-up.sql', [
        id.PETITION,
        id.PHIEU_YEU_CAU,
      ]),
    );
    expect(await next('PETITION')).toBe('2027-10');
    expect(await next('PHIEU_YEU_CAU')).toBe('0002/PYC-PC02-Đ1');
  });

  it('the migration sets 15/12 where nothing is set and leaves a start day an administrator chose', async () => {
    const { db } = scratch;
    await db.documentNumberTemplate.update({
      where: { id: id.PETITION },
      data: {
        counterConfig: json(
          buildCounterConfigForTest(
            TEMPLATES_FOR_TEST.find((t) => t.documentType === 'PETITION')!,
            undefined,
          ),
        ),
      },
    });
    await db.documentNumberTemplate.update({
      where: { id: id.PHIEU_YEU_CAU },
      data: {
        counterConfig: json(
          buildCounterConfigForTest(
            TEMPLATES_FOR_TEST.find((t) => t.documentType === 'PHIEU_YEU_CAU')!,
            {
              month: 1,
              day: 1,
            },
          ),
        ),
      },
    });
    const migration = ownStatement(
      'prisma/migrations/20261216100000_numbering_year_starts_15_12/migration.sql',
      [id.PETITION, id.PHIEU_YEU_CAU],
    );
    await scratch.pg.query(migration);
    await scratch.pg.query(migration); // idempotent
    const read = async (templateId: string) =>
      (
        (
          await db.documentNumberTemplate.findUniqueOrThrow({
            where: { id: templateId },
          })
        ).counterConfig as {
          yearStartsOn?: unknown;
        }
      ).yearStartsOn;
    expect(await read(id.PETITION)).toEqual({ month: 12, day: 15 });
    expect(await read(id.PHIEU_YEU_CAU)).toEqual({ month: 1, day: 1 });
  });
});
