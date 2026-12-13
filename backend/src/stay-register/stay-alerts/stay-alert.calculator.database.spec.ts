import { randomUUID } from 'node:crypto';
import type { Prisma, StayEntry } from '@prisma/client';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../../common/testing/scratch-database';
import { DEFAULT_STAY_SETTINGS, type StaySettings } from '../stay-settings';
import {
  calculateStayAlerts,
  type StayAlertItem,
} from './stay-alert.calculator';

/**
 * One pass of the bell calculator (SPEC L9, BR-10, BR-11, K-09; AC-49, AC-50, AC-95, AC-97, E-19), ON REAL POSTGRESQL.
 *
 * Expected values come from the SPEC, not from running the code: only an ACTIVE entry of the suspension register with an
 * end date and not "Không áp dụng" has a level; every change of level raises the level generation; a heavier level gives
 * one item to tell, a lighter one none; "Đã hết thời hiệu" is told again every N days (setting, 7 by default) until it is
 * recorded; a second run on the same Vietnamese day gives nothing. The day is the Vietnamese one: 23:59 and 00:00 in
 * Việt Nam are 16:59 and 17:00 UTC of the day before.
 *
 * The suite makes its own rows (tagged by a random code), passes their ids to every pass so that no other row is
 * touched, and deletes only them.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** The instant `hh:mm` of the Vietnamese day `iso` (UTC+7). */
const vn = (iso: string, hhmm = '09:00') =>
  new Date(new Date(`${iso}T${hhmm}:00.000+07:00`).getTime());

/** The settings of SPEC (12 / 6 / 3 months, a reminder every 7 days), whatever the scratch database holds. */
const SPEC_SETTINGS: StaySettings = DEFAULT_STAY_SETTINGS;

run('calculateStayAlerts on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;
  const tag = `sac-${randomUUID().slice(0, 8)}`;
  let recipientId: string;
  let n = 0;

  /** An ACTIVE suspension entry whose limitation ends on `endsOn`, unless said otherwise. */
  const seeded = (
    endsOn: string | null,
    over: Partial<Prisma.StayEntryUncheckedCreateInput> = {},
  ) => {
    n += 1;
    return scratch.db.stayEntry.create({
      data: {
        code: `${tag}-${n}`,
        register: 'SUSPENSION',
        recordKind: 'INCIDENT',
        source: 'MANUAL',
        content: `${tag} seeded ${n}`,
        decisionDate: day('2020-01-01'),
        limitationEndsOn: endsOn ? day(endsOn) : null,
        limitationMode: 'MANUAL',
        ...over,
      },
    });
  };

  const reload = (entryId: string) =>
    scratch.db.stayEntry.findUniqueOrThrow({ where: { id: entryId } });

  /** One pass over the given entries only, with the settings of SPEC. */
  const pass = (
    entries: StayEntry[],
    now: Date,
    settings: StaySettings = SPEC_SETTINGS,
  ) =>
    calculateStayAlerts(scratch.db, now, {
      entryIds: entries.map((entry) => entry.id),
      settings,
    });

  const itemsOf = async (
    entries: StayEntry[],
    now: Date,
    settings?: StaySettings,
  ): Promise<StayAlertItem[]> => (await pass(entries, now, settings)).items;

  /** What the sender of Task 81 writes once the item is told: the mark of the one recipient of these tests. */
  const markSent = (item: StayAlertItem, sentAt: Date) =>
    scratch.db.stayAlertSent.create({
      data: {
        entryId: item.entryId,
        levelGeneration: item.levelGeneration,
        level: item.level,
        recipientId,
        repeatSequence: item.repeatSequence,
        sentAt,
      },
    });

  const setEndsOn = (entry: StayEntry, endsOn: string) =>
    scratch.db.stayEntry.update({
      where: { id: entry.id },
      data: { limitationEndsOn: day(endsOn) },
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url!);
    const role = await scratch.db.role.create({
      data: { name: `${tag}-recipient` },
    });
    recipientId = (
      await scratch.db.user.create({
        data: {
          username: `${tag}-recipient`,
          firstName: 'recipient',
          passwordHash: 'x',
          roleId: role.id,
        },
      })
    ).id;
  });

  afterAll(async () => {
    const { db } = scratch;
    // The sent marks go with their entry (cascade).
    await db.stayEntry.deleteMany({ where: { code: { startsWith: tag } } });
    await db.user.deleteMany({ where: { id: recipientId } });
    await db.role.deleteMany({ where: { name: { startsWith: tag } } });
    await scratch.close();
  });

  describe('the level and its generation (AC-49, BR-11)', () => {
    it('turns at midnight in Việt Nam: 23:59 is still the day before, 00:00 is the next day (D = 28/02/2027)', async () => {
      const entry = await seeded('2027-02-28');

      // 27/11/2026 is YELLOW; at 23:59 in Việt Nam it is still 27/11 (16:59 UTC).
      expect(await itemsOf([entry], vn('2026-11-27', '23:59'))).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 1,
          level: 'YELLOW',
          repeatSequence: 0,
        },
      ]);
      // 00:00 on 28/11 in Việt Nam is 17:00 UTC on 27/11: already RED.
      expect(await itemsOf([entry], vn('2026-11-28', '00:00'))).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 2,
          level: 'RED',
          repeatSequence: 0,
        },
      ]);
      // D itself is still RED, at its last minute.
      expect(await itemsOf([entry], vn('2027-02-28', '23:59'))).toEqual([]);
      // D + 1 at 00:00 is "Đã hết".
      expect(await itemsOf([entry], vn('2027-03-01', '00:00'))).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 3,
          level: 'EXPIRED',
          repeatSequence: 0,
        },
      ]);
      const stored = await reload(entry.id);
      expect(stored.alertGeneration).toBe(3);
      expect(stored.alertedLevel).toBe('EXPIRED');
    });

    it('a level first seen as GREEN is told (NONE → GREEN is heavier), from the 12-month day, not the day before', async () => {
      const entry = await seeded('2027-08-15');
      expect(await itemsOf([entry], vn('2026-08-14', '23:59'))).toEqual([]);
      expect((await reload(entry.id)).alertGeneration).toBe(0);
      expect(await itemsOf([entry], vn('2026-08-15', '00:00'))).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 1,
          level: 'GREEN',
          repeatSequence: 0,
        },
      ]);
    });

    it('a second run on the same day gives nothing and leaves the generation as it is (AC-50)', async () => {
      const entry = await seeded('2027-02-28');
      expect(await itemsOf([entry], vn('2026-12-01', '07:00'))).toHaveLength(1);
      const after = await reload(entry.id);
      const second = await pass([entry], vn('2026-12-01', '07:00'));
      const third = await pass([entry], vn('2026-12-01', '23:59'));
      expect(second.items).toEqual([]);
      expect(third.items).toEqual([]);
      expect(second.levelChanges).toBe(0);
      const stored = await reload(entry.id);
      expect(stored.alertGeneration).toBe(after.alertGeneration);
      expect(stored.alertedLevel).toBe('RED');
    });

    it('does not move the stamp a person edits against (updatedAt) when the level changes', async () => {
      const entry = await seeded('2027-02-28');
      const before = await reload(entry.id);
      expect(await itemsOf([entry], vn('2026-12-01'))).toHaveLength(1);
      const after = await reload(entry.id);
      expect(after.alertGeneration).toBe(1);
      expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    });

    it('RED → YELLOW tells nobody, and back to RED is a new generation told exactly once (AC-95, E-19)', async () => {
      const entry = await seeded('2027-02-28');
      const today = vn('2026-12-10');
      expect(await itemsOf([entry], today)).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 1,
          level: 'RED',
          repeatSequence: 0,
        },
      ]);

      // The limitation is corrected so that the entry is YELLOW: the level is lighter, nobody is told.
      await setEndsOn(entry, '2027-05-31');
      const lighter = await pass([entry], today);
      expect(lighter.items).toEqual([]);
      expect(lighter.levelChanges).toBe(1);
      expect(await reload(entry.id)).toMatchObject({
        alertGeneration: 2,
        alertedLevel: 'YELLOW',
      });

      // Corrected back: RED again is generation 3, told once.
      await setEndsOn(entry, '2027-02-28');
      expect(await itemsOf([entry], today)).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 3,
          level: 'RED',
          repeatSequence: 0,
        },
      ]);
      expect(await itemsOf([entry], today)).toEqual([]);
    });

    it('an expired entry whose limitation grows tells nobody (E-11)', async () => {
      const entry = await seeded('2026-11-30');
      const today = vn('2026-12-10');
      expect((await itemsOf([entry], today))[0]?.level).toBe('EXPIRED');
      await setEndsOn(entry, '2030-01-01');
      expect(await itemsOf([entry], today)).toEqual([]);
      expect(await reload(entry.id)).toMatchObject({
        alertGeneration: 2,
        alertedLevel: 'NONE',
      });
    });

    it('marked "Không áp dụng" after a level was told: the level goes back to NONE silently, and a recompute that is RED tells again', async () => {
      const entry = await seeded('2027-02-28');
      const today = vn('2026-12-10');
      expect(await itemsOf([entry], today)).toHaveLength(1);

      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { limitationMode: 'NOT_APPLICABLE', limitationEndsOn: null },
      });
      expect(await itemsOf([entry], today)).toEqual([]);
      expect(await reload(entry.id)).toMatchObject({
        alertGeneration: 2,
        alertedLevel: 'NONE',
      });

      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { limitationMode: 'MANUAL', limitationEndsOn: day('2027-02-28') },
      });
      expect(await itemsOf([entry], today)).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 3,
          level: 'RED',
          repeatSequence: 0,
        },
      ]);
    });

    it('takes the thresholds of the settings it is given', async () => {
      const entry = await seeded('2027-02-28');
      // 28/12/2026 is 2 months before D: RED by SPEC, YELLOW when red starts at 1 month.
      const settings: StaySettings = {
        ...SPEC_SETTINGS,
        alertThresholds: { greenMonths: 12, yellowMonths: 6, redMonths: 1 },
      };
      expect(await itemsOf([entry], vn('2026-12-28'), settings)).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 1,
          level: 'YELLOW',
          repeatSequence: 0,
        },
      ]);
    });

    it('touches only the entries it is given', async () => {
      const given = await seeded('2027-02-28');
      const other = await seeded('2027-02-28');
      expect(await itemsOf([given], vn('2026-12-10'))).toHaveLength(1);
      expect(await itemsOf([], vn('2026-12-10'))).toEqual([]);
      expect(await reload(other.id)).toMatchObject({
        alertGeneration: 0,
        alertedLevel: 'NONE',
      });
    });
  });

  describe('"Đã hết thời hiệu" told again every N days (AC-50)', () => {
    /** An entry told EXPIRED on 01/12/2026 (D = 30/11/2026), with the mark of that bell written at 07:00. */
    const toldExpired = async () => {
      const entry = await seeded('2026-11-30');
      const first = vn('2026-12-01', '07:00');
      const [item] = await itemsOf([entry], first);
      expect(item).toEqual({
        entryId: entry.id,
        levelGeneration: 1,
        level: 'EXPIRED',
        repeatSequence: 0,
      });
      await markSent(item, first);
      return entry;
    };

    it('nothing on day 6, repeat 1 on day 7 (even at 00:00), nothing again that day, repeat 2 on day 14', async () => {
      const entry = await toldExpired();
      expect(await itemsOf([entry], vn('2026-12-07', '23:59'))).toEqual([]);
      const [repeat] = await itemsOf([entry], vn('2026-12-08', '00:00'));
      expect(repeat).toEqual({
        entryId: entry.id,
        levelGeneration: 1,
        level: 'EXPIRED',
        repeatSequence: 1,
      });
      await markSent(repeat, vn('2026-12-08', '00:00'));
      expect(await itemsOf([entry], vn('2026-12-08', '07:00'))).toEqual([]);
      expect(await itemsOf([entry], vn('2026-12-14'))).toEqual([]);
      expect(await itemsOf([entry], vn('2026-12-15'))).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 1,
          level: 'EXPIRED',
          repeatSequence: 2,
        },
      ]);
      // The generation does not move with the repeats.
      expect((await reload(entry.id)).alertGeneration).toBe(1);
    });

    it('a repeat not yet sent stays due (the sender failed), and missed weeks come as one item with the current number', async () => {
      const entry = await toldExpired();
      expect(await itemsOf([entry], vn('2026-12-08'))).toHaveLength(1);
      // Nothing was marked: still due the next day.
      expect(await itemsOf([entry], vn('2026-12-09'))).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 1,
          level: 'EXPIRED',
          repeatSequence: 1,
        },
      ]);
      // 22 days after the first bell: one item, number 3.
      expect(await itemsOf([entry], vn('2026-12-23'))).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 1,
          level: 'EXPIRED',
          repeatSequence: 3,
        },
      ]);
    });

    it('counts the days of the reminder setting', async () => {
      const entry = await toldExpired();
      const everyThree = { ...SPEC_SETTINGS, reminderRepeatDays: 3 };
      expect(await itemsOf([entry], vn('2026-12-03'), everyThree)).toEqual([]);
      expect(await itemsOf([entry], vn('2026-12-04'), everyThree)).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 1,
          level: 'EXPIRED',
          repeatSequence: 1,
        },
      ]);
    });

    it('stops once the expiry is recorded (expiryConfirmed)', async () => {
      const entry = await toldExpired();
      await scratch.db.stayEntry.update({
        where: { id: entry.id },
        data: { expiryConfirmed: true },
      });
      expect(await itemsOf([entry], vn('2026-12-08'))).toEqual([]);
    });

    it('repeats nothing that was never told to anyone (no mark of the generation)', async () => {
      const entry = await seeded('2026-11-30');
      expect(await itemsOf([entry], vn('2026-12-01'))).toHaveLength(1);
      expect(await itemsOf([entry], vn('2026-12-08'))).toEqual([]);
    });

    it('counts from the bell of the current generation, not from a mark of an older one', async () => {
      const entry = await toldExpired();
      // Corrected out of EXPIRED and back on 05/12: generation 3, told that day.
      await setEndsOn(entry, '2030-01-01');
      expect(await itemsOf([entry], vn('2026-12-05'))).toEqual([]);
      await setEndsOn(entry, '2026-11-30');
      const [again] = await itemsOf([entry], vn('2026-12-05'));
      expect(again).toEqual({
        entryId: entry.id,
        levelGeneration: 3,
        level: 'EXPIRED',
        repeatSequence: 0,
      });
      await markSent(again, vn('2026-12-05'));
      // 7 days after the first bell of generation 1, only 3 after generation 3: nothing.
      expect(await itemsOf([entry], vn('2026-12-08'))).toEqual([]);
      expect(await itemsOf([entry], vn('2026-12-12'))).toEqual([
        {
          entryId: entry.id,
          levelGeneration: 3,
          level: 'EXPIRED',
          repeatSequence: 1,
        },
      ]);
    });
  });

  describe('entries that have no level (AC-97, AC-48)', () => {
    const today = vn('2026-12-10');

    it.each([
      'RESTORED',
      'EXPIRED',
      'MOVED_TO_DISCONTINUATION',
      'MERGED',
      'RECONCILED',
    ] as const)(
      'an ended entry (%s) gives no item and keeps its generation',
      async (status) => {
        const entry = await seeded('2026-11-30', {
          status,
          endedAt: day('2026-06-01'),
          alertGeneration: 4,
          alertedLevel: 'RED',
        });
        const result = await pass([entry], today);
        expect(result.items).toEqual([]);
        expect(result.levelChanges).toBe(0);
        expect(await reload(entry.id)).toMatchObject({
          alertGeneration: 4,
          alertedLevel: 'RED',
        });
      },
    );

    it('an entry of the discontinuation register gives no item, even expired', async () => {
      const entry = await seeded('2026-11-30', {
        register: 'DISCONTINUATION',
        recordKind: 'CASE',
      });
      const result = await pass([entry], today);
      expect(result.items).toEqual([]);
      expect(await reload(entry.id)).toMatchObject({
        alertGeneration: 0,
        alertedLevel: 'NONE',
      });
    });

    it('"Không áp dụng" and an entry with no end date give no item', async () => {
      const notApplicable = await seeded('2026-11-30', {
        limitationMode: 'NOT_APPLICABLE',
      });
      const noDate = await seeded(null);
      const result = await pass([notApplicable, noDate], today);
      expect(result.items).toEqual([]);
      expect(result.levelChanges).toBe(0);
      for (const entry of [notApplicable, noDate]) {
        expect(await reload(entry.id)).toMatchObject({
          alertGeneration: 0,
          alertedLevel: 'NONE',
        });
      }
    });
  });

  describe('a pass over the whole register', () => {
    it('runs inside the caller transaction with the stored settings, and its writes go with a rollback (K-09)', async () => {
      const entry = await seeded('2027-02-28');
      const rolledBack = new Error('rolled back on purpose');
      let seen: StayAlertItem[] = [];
      await expect(
        scratch.db.$transaction(async (tx: Prisma.TransactionClient) => {
          seen = (await calculateStayAlerts(tx, vn('2026-12-10'))).items;
          throw rolledBack;
        }),
      ).rejects.toBe(rolledBack);
      // Every ACTIVE suspension entry of the database was in the pass, ours among them. D is 2.6 months away and the
      // green threshold of any stored settings is at least 3 months (they strictly fall to a red of 1 or more): a level.
      expect(seen.map((item) => item.entryId)).toContain(entry.id);
      expect(await reload(entry.id)).toMatchObject({
        alertGeneration: 0,
        alertedLevel: 'NONE',
      });
    });

    it('two passes at once raise the generation once and tell the level once', async () => {
      const entry = await seeded('2027-02-28');
      const today = vn('2026-12-10');
      const other = await openScratchDatabase(url!);
      try {
        let release!: () => void;
        const held = new Promise<void>((resolve) => (release = resolve));
        let firstReady!: () => void;
        const firstDone = new Promise<void>(
          (resolve) => (firstReady = resolve),
        );
        // The first pass raises the generation and holds its transaction open.
        const first = scratch.db.$transaction(
          async (tx: Prisma.TransactionClient) => {
            const result = await calculateStayAlerts(tx, today, {
              entryIds: [entry.id],
              settings: SPEC_SETTINGS,
            });
            firstReady();
            await held;
            return result;
          },
          { timeout: 60_000 },
        );
        await firstDone;
        // The second read the old generation and now waits on the row the first holds.
        const second = calculateStayAlerts(other.db, today, {
          entryIds: [entry.id],
          settings: SPEC_SETTINGS,
        });
        for (let waited = 0; ; waited += 1) {
          const { rows } = await scratch.pg.query<{ waiting: number }>(
            `SELECT count(*)::int AS waiting FROM pg_stat_activity
              WHERE wait_event_type = 'Lock' AND query LIKE '%stay_entries%alertGeneration%'`,
          );
          if (rows[0].waiting > 0) break;
          if (waited > 2_000) throw new Error('the second pass never waited');
          await new Promise((resolve) => setImmediate(resolve));
        }
        release();
        const results = [await first, await second];
        expect(results.flatMap((result) => result.items)).toEqual([
          {
            entryId: entry.id,
            levelGeneration: 1,
            level: 'RED',
            repeatSequence: 0,
          },
        ]);
        expect(results.map((result) => result.levelChanges)).toEqual([1, 0]);
        expect((await reload(entry.id)).alertGeneration).toBe(1);
      } finally {
        await other.close();
      }
    });
  });
});
