import type { Prisma } from '@prisma/client';
import {
  numberingYear,
  UNIT_NUMBERING_YEAR_STARTS_ON,
} from '../document-numbers/period-key.util';
import {
  openScratchDatabase,
  type ScratchDatabase,
} from '../common/testing/scratch-database';
import { takeTurnOnSharedRow } from '../common/testing/shared-row-turn';
import {
  nextStayCode,
  nextStayCodes,
  isSerializationConflict,
} from './stay-entry-code';

/**
 * The code of a register entry, ON REAL POSTGRESQL (SPEC BR-25, K-07, E-12, AC-16, AC-118).
 *
 * Expected values come from the SPEC, not from running the code:
 *   `TDC-<year>-<5 digits>` for the suspension register and `DC-<year>-<5 digits>` for the discontinuation register;
 *   the year is the year of the DECISION date (a decision of 1999 gives `TDC-1999-00001`), the year of creation only
 *   when the entry has no decision date;
 *   the counter belongs to the register and moves per (register, year); two commands that create entries at the same
 *   time never get the same code; a number given is never given again (deleting an entry does not give it back, and
 *   the code never depends on the entries that exist), but a transaction that rolls back takes its number with it;
 *   the number sequences of the other document types are not touched (K-07).
 *
 * The suite owns the counter rows of the years 1999 and 2098 only and removes just those.
 *
 * The year is the NUMBERING year of the setting `NAM_DANH_SO_BAT_DAU` (16/12/2026): the suite takes its turn on that
 * shared row, sets 15/12 (the unit's day) for the cases below, and puts back what it found.
 */
const url = process.env.DYN_REPORTS_DATABASE_URL;
const run = url ? describe : describe.skip;

// In CI a missing database is a failure, not a suite silently skipped.
if (process.env.DYN_REPORTS_DATABASE_REQUIRED === '1') {
  it('the database gate has a database to run against', () => {
    expect(url).toBeTruthy();
  });
}

const OLD_YEAR = 1999;
const FAR_YEAR = 2098;
const OWN_YEARS = [OLD_YEAR, FAR_YEAR];

/** A date-only value as the `decisionDate` column hands it back: midnight UTC of the calendar date. */
const dateOnly = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** The year a code would carry, without touching a counter this suite does not own. */
const numberingYearOf = (day: Date) =>
  numberingYear(day, UNIT_NUMBERING_YEAR_STARTS_ON);

run('stay entry code on PostgreSQL', () => {
  jest.setTimeout(120_000);
  let scratch: ScratchDatabase;

  const issue = (
    register: 'SUSPENSION' | 'DISCONTINUATION',
    decisionDate: Date | null | undefined,
    now?: Date,
  ) =>
    scratch.db.$transaction((tx) =>
      nextStayCode(tx, register, decisionDate, now),
    );

  const clearOwnCounters = () =>
    scratch.pg.query(
      `DELETE FROM stay_code_counters WHERE year = ANY($1::int[])`,
      [OWN_YEARS],
    );

  const lastNumber = async (register: string, year: number) => {
    const { rows } = await scratch.pg.query(
      `SELECT "lastNumber" FROM stay_code_counters WHERE register = $1::"StayRegisterKind" AND year = $2`,
      [register, year],
    );
    return rows.length
      ? Number((rows[0] as { lastNumber: number }).lastNumber)
      : null;
  };

  const seedCounter = (register: string, year: number, last: number) =>
    scratch.pg.query(
      `INSERT INTO stay_code_counters (id, register, year, "lastNumber", "updatedAt")
       VALUES (gen_random_uuid()::text, $1::"StayRegisterKind", $2, $3, now())`,
      [register, year, last],
    );

  const SETTING = 'NAM_DANH_SO_BAT_DAU';
  let found: { value: string; label: string } | null = null;
  const setYearStart = (value: string) =>
    scratch.db.systemSetting.upsert({
      where: { key: SETTING },
      update: { value },
      create: { key: SETTING, value, label: 'stay-entry-code spec' },
    });

  beforeAll(async () => {
    scratch = await openScratchDatabase(url as string);
    await takeTurnOnSharedRow(scratch.pg, 'numbering-year-start');
    found = await scratch.db.systemSetting.findUnique({
      where: { key: SETTING },
      select: { value: true, label: true },
    });
    await setYearStart('15/12');
  });

  beforeEach(clearOwnCounters);

  afterAll(async () => {
    try {
      await clearOwnCounters();
      await scratch.db.systemSetting.deleteMany({ where: { key: SETTING } });
      if (found) {
        await scratch.db.systemSetting.create({
          data: { key: SETTING, value: found.value, label: found.label },
        });
      }
    } finally {
      await scratch.close();
    }
  });

  describe('format and year', () => {
    it('gives TDC-1999-00001 to the first suspension decided in 1999 (E-12)', async () => {
      expect(await issue('SUSPENSION', dateOnly('1999-06-15'))).toBe(
        'TDC-1999-00001',
      );
    });

    it('gives DC-1999-00001 to the first discontinuation decided in 1999', async () => {
      expect(await issue('DISCONTINUATION', dateOnly('1999-06-15'))).toBe(
        'DC-1999-00001',
      );
    });

    // The numbering year of the unit begins on 15 December (owner's order, 16/12/2026): 15/12/1998 opens 1999 and
    // 14/12/1999 is its last day, whatever the server zone.
    it('takes the numbering year of the decision date on both of its edges, whatever the server zone', async () => {
      expect(await issue('SUSPENSION', dateOnly('1998-12-15'))).toBe(
        'TDC-1999-00001',
      );
      expect(await issue('SUSPENSION', dateOnly('1999-01-01'))).toBe(
        'TDC-1999-00002',
      );
      expect(await issue('SUSPENSION', dateOnly('1999-12-14'))).toBe(
        'TDC-1999-00003',
      );
    });

    it('a decision of 14/12/1998 still belongs to 1998, not to 1999', async () => {
      expect(await issue('SUSPENSION', dateOnly('1999-06-15'))).toBe(
        'TDC-1999-00001',
      );
      expect(await lastNumber('SUSPENSION', 1999)).toBe(1);
      expect(numberingYearOf(dateOnly('1998-12-14'))).toBe(1998);
    });

    it('with the setting at 01/01 the code carries the calendar year: 20/12/1999 keeps 1999', async () => {
      await setYearStart('01/01');
      try {
        expect(await issue('SUSPENSION', dateOnly('1999-12-20'))).toBe(
          'TDC-1999-00001',
        );
      } finally {
        await setYearStart('15/12');
      }
    });

    it('an entry created on 20/12/2097 without a decision date takes 2098', async () => {
      expect(
        await issue('SUSPENSION', null, new Date('2097-12-20T03:00:00.000Z')),
      ).toBe('TDC-2098-00001');
    });

    it('takes the year of creation when the entry has no decision date (null and undefined)', async () => {
      const now = new Date('2098-03-04T05:06:07.000Z');
      expect(await issue('SUSPENSION', null, now)).toBe('TDC-2098-00001');
      expect(await issue('DISCONTINUATION', undefined, now)).toBe(
        'DC-2098-00001',
      );
    });

    it('reads the year of creation on the Vietnam calendar, not on the UTC one', async () => {
      // 23:30 UTC on 31 Dec 2097 is 06:30 on 1 Jan 2098 in Vietnam.
      const now = new Date('2097-12-31T23:30:00.000Z');
      expect(await issue('SUSPENSION', null, now)).toBe('TDC-2098-00001');
    });

    it('uses the clock of the machine when no clock is given', async () => {
      // Only `Date` is faked: the database driver keeps its real timers.
      jest.useFakeTimers({
        now: new Date('2098-06-01T03:00:00.000Z'),
        doNotFake: [
          'nextTick',
          'setImmediate',
          'clearImmediate',
          'setInterval',
          'clearInterval',
          'setTimeout',
          'clearTimeout',
          'queueMicrotask',
          'performance',
          'hrtime',
        ],
      });
      try {
        expect(await issue('SUSPENSION', null)).toBe('TDC-2098-00001');
      } finally {
        jest.useRealTimers();
      }
    });

    it('refuses a decision date that is not a valid instant', async () => {
      await expect(issue('SUSPENSION', new Date('nope'))).rejects.toThrow(
        'STAY_CODE_DATE_INVALID',
      );
      await expect(issue('SUSPENSION', null, new Date('nope'))).rejects.toThrow(
        'STAY_CODE_DATE_INVALID',
      );
      expect(await lastNumber('SUSPENSION', OLD_YEAR)).toBeNull();
    });
  });

  describe('the counter', () => {
    it('gives 00002 to the second call of the same (register, year) and counts up', async () => {
      expect(await issue('SUSPENSION', dateOnly('1999-02-02'))).toBe(
        'TDC-1999-00001',
      );
      expect(await issue('SUSPENSION', dateOnly('1999-09-09'))).toBe(
        'TDC-1999-00002',
      );
      expect(await issue('SUSPENSION', dateOnly('1999-10-10'))).toBe(
        'TDC-1999-00003',
      );
      expect(await lastNumber('SUSPENSION', OLD_YEAR)).toBe(3);
    });

    it('counts the two registers and the different years independently', async () => {
      expect(await issue('SUSPENSION', dateOnly('1999-02-02'))).toBe(
        'TDC-1999-00001',
      );
      expect(await issue('SUSPENSION', dateOnly('1999-03-03'))).toBe(
        'TDC-1999-00002',
      );
      expect(await issue('DISCONTINUATION', dateOnly('1999-02-02'))).toBe(
        'DC-1999-00001',
      );
      expect(await issue('SUSPENSION', dateOnly('2098-02-02'))).toBe(
        'TDC-2098-00001',
      );
      expect(await issue('DISCONTINUATION', dateOnly('2098-02-02'))).toBe(
        'DC-2098-00001',
      );
      expect(await issue('DISCONTINUATION', dateOnly('1999-05-05'))).toBe(
        'DC-1999-00002',
      );
      expect(await issue('SUSPENSION', dateOnly('1999-04-04'))).toBe(
        'TDC-1999-00003',
      );
    });

    it('continues from the counter, not from the entries that exist: a number of a deleted entry is not given again', async () => {
      // 41 numbers were given before; no entry exists any more (all deleted). The next number is 42.
      await seedCounter('SUSPENSION', OLD_YEAR, 41);
      expect(await issue('SUSPENSION', dateOnly('1999-01-01'))).toBe(
        'TDC-1999-00042',
      );
      expect(await lastNumber('SUSPENSION', OLD_YEAR)).toBe(42);
    });

    it('keeps the digits growing past 99999 instead of wrapping or failing', async () => {
      await seedCounter('SUSPENSION', OLD_YEAR, 99999);
      expect(await issue('SUSPENSION', dateOnly('1999-01-01'))).toBe(
        'TDC-1999-100000',
      );
      expect(await issue('SUSPENSION', dateOnly('1999-01-01'))).toBe(
        'TDC-1999-100001',
      );
    });

    it('takes the number back with the transaction when it rolls back, and the next call gets it', async () => {
      const failed = scratch.db.$transaction(async (tx) => {
        expect(
          await nextStayCode(tx, 'SUSPENSION', dateOnly('1999-01-01')),
        ).toBe('TDC-1999-00001');
        throw new Error('the entry could not be saved');
      });
      await expect(failed).rejects.toThrow('the entry could not be saved');
      // Nothing was consumed: not even the counter row of the year exists.
      expect(await lastNumber('SUSPENSION', OLD_YEAR)).toBeNull();
      expect(await issue('SUSPENSION', dateOnly('1999-01-01'))).toBe(
        'TDC-1999-00001',
      );

      const failedAgain = scratch.db.$transaction(async (tx) => {
        await nextStayCode(tx, 'SUSPENSION', dateOnly('1999-01-01'));
        throw new Error('rolled back');
      });
      await expect(failedAgain).rejects.toThrow('rolled back');
      expect(await lastNumber('SUSPENSION', OLD_YEAR)).toBe(1);
      expect(await issue('SUSPENSION', dateOnly('1999-01-01'))).toBe(
        'TDC-1999-00002',
      );
    });

    it('gives two codes in one transaction when one command makes two entries', async () => {
      const codes = await scratch.db.$transaction(async (tx) => [
        await nextStayCode(tx, 'SUSPENSION', dateOnly('1999-01-01')),
        await nextStayCode(tx, 'SUSPENSION', dateOnly('1999-01-01')),
      ]);
      expect(codes).toEqual(['TDC-1999-00001', 'TDC-1999-00002']);
    });
  });

  describe('at the same time', () => {
    it('gives 20 commands creating at once 20 different codes, 1 to 20 with no hole', async () => {
      const codes = await Promise.all(
        Array.from({ length: 20 }, () =>
          issue('SUSPENSION', dateOnly('1999-07-07')),
        ),
      );
      expect(new Set(codes).size).toBe(20);
      const expected = Array.from(
        { length: 20 },
        (_, i) => `TDC-1999-${String(i + 1).padStart(5, '0')}`,
      );
      expect([...codes].sort()).toEqual(expected);
      expect(await lastNumber('SUSPENSION', OLD_YEAR)).toBe(20);
    });

    it('keeps the two registers apart when both are hit at once, and a failing command leaves no hole behind', async () => {
      const failing = Array.from({ length: 5 }, () =>
        scratch.db
          .$transaction(async (tx) => {
            await nextStayCode(tx, 'DISCONTINUATION', dateOnly('1999-07-07'));
            throw new Error('rolled back');
          })
          .catch(() => 'rolled back'),
      );
      const suspensions = Array.from({ length: 10 }, () =>
        issue('SUSPENSION', dateOnly('1999-07-07')),
      );
      const discontinuations = Array.from({ length: 10 }, () =>
        issue('DISCONTINUATION', dateOnly('1999-07-07')),
      );
      const [, tdc, dc] = await Promise.all([
        Promise.all(failing),
        Promise.all(suspensions),
        Promise.all(discontinuations),
      ]);
      const sequence = (prefix: string) =>
        Array.from(
          { length: 10 },
          (_, i) => `${prefix}-1999-${String(i + 1).padStart(5, '0')}`,
        );
      expect([...tdc].sort()).toEqual(sequence('TDC'));
      // The five rolled-back commands consumed nothing: the discontinuations are exactly 1..10.
      expect([...dc].sort()).toEqual(sequence('DC').sort());
      expect(await lastNumber('DISCONTINUATION', OLD_YEAR)).toBe(10);
    });
  });

  describe('the other number sequences (K-07)', () => {
    it('leaves the counters and the log of the document numbers exactly as they were', async () => {
      const snapshot = async () => {
        const counters = await scratch.pg.query(
          `SELECT id, "templateId", "periodKey", "currentValue", "updatedAt"
           FROM document_number_counters ORDER BY id`,
        );
        const logs = await scratch.pg.query(
          `SELECT count(*)::int AS n FROM document_number_logs`,
        );
        const templates = await scratch.pg.query(
          `SELECT count(*)::int AS n, max("updatedAt") AS latest FROM document_number_templates`,
        );
        return {
          counters: counters.rows,
          logs: logs.rows,
          templates: templates.rows,
        };
      };
      const before = await snapshot();
      await issue('SUSPENSION', dateOnly('1999-01-01'));
      await issue('DISCONTINUATION', dateOnly('1999-01-01'));
      const now = new Date('2098-06-01T03:00:00.000Z');
      await Promise.all(
        Array.from({ length: 5 }, () => issue('SUSPENSION', null, now)),
      );
      expect(await snapshot()).toEqual(before);
    });
  });

  describe('serialization conflicts', () => {
    it('refuses to retry forever: a conflict that never clears surfaces after a bounded number of tries', async () => {
      let calls = 0;
      const conflicting = {
        // No row of the start-day setting: the calendar year (these cases are about conflicts, not years).
        systemSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        $executeRawUnsafe: jest.fn().mockResolvedValue(0),
        $queryRaw: jest.fn().mockImplementation(() => {
          calls += 1;
          return Promise.reject(
            Object.assign(new Error('could not serialize access'), {
              code: 'P2034',
            }),
          );
        }),
      } as unknown as Prisma.TransactionClient;
      await expect(
        nextStayCode(conflicting, 'SUSPENSION', dateOnly('1999-01-01')),
      ).rejects.toThrow('could not serialize access');
      expect(calls).toBeGreaterThan(1);
      expect(calls).toBeLessThanOrEqual(5);
    });

    it('retries after a conflict and uses the next attempt when it clears', async () => {
      let calls = 0;
      const flaky = {
        // No row of the start-day setting: the calendar year (these cases are about conflicts, not years).
        systemSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        $executeRawUnsafe: jest.fn().mockResolvedValue(0),
        $queryRaw: jest.fn().mockImplementation(() => {
          calls += 1;
          return calls === 1
            ? Promise.reject(
                Object.assign(new Error('deadlock detected'), {
                  code: 'P2034',
                }),
              )
            : Promise.resolve([{ lastNumber: 7 }]);
        }),
      } as unknown as Prisma.TransactionClient;
      expect(
        await nextStayCode(flaky, 'DISCONTINUATION', dateOnly('1999-01-01')),
      ).toBe('DC-1999-00007');
      expect(calls).toBe(2);
    });

    it('does not retry an error that is not a conflict', async () => {
      let calls = 0;
      const broken = {
        // No row of the start-day setting: the calendar year (these cases are about conflicts, not years).
        systemSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        $executeRawUnsafe: jest.fn().mockResolvedValue(0),
        $queryRaw: jest.fn().mockImplementation(() => {
          calls += 1;
          return Promise.reject(new Error('connection lost'));
        }),
      } as unknown as Prisma.TransactionClient;
      await expect(
        nextStayCode(broken, 'SUSPENSION', dateOnly('1999-01-01')),
      ).rejects.toThrow('connection lost');
      expect(calls).toBe(1);
    });

    it('recognises the serialization and deadlock codes however the driver wraps them', () => {
      const conflict = (shape: unknown) => isSerializationConflict(shape);
      expect(conflict({ code: 'P2034' })).toBe(true);
      expect(conflict({ code: '40001' })).toBe(true);
      expect(conflict({ code: '40P01' })).toBe(true);
      expect(conflict({ code: 'P2010', meta: { code: '40001' } })).toBe(true);
      expect(conflict({ code: 'P2010', meta: { code: '40P01' } })).toBe(true);
      expect(conflict({ cause: { originalCode: '40001' } })).toBe(true);
      // The shape the Prisma driver adapter gives a raw query that lost a write conflict (seen on PostgreSQL 18).
      expect(
        conflict({
          code: 'P2010',
          meta: { driverAdapterError: { cause: { originalCode: '40001' } } },
        }),
      ).toBe(true);
      expect(
        conflict({
          code: 'P2010',
          meta: { driverAdapterError: { cause: { originalCode: '23505' } } },
        }),
      ).toBe(false);
      expect(conflict({ code: '23505' })).toBe(false);
      expect(conflict(new Error('x'))).toBe(false);
      expect(conflict(null)).toBe(false);
      expect(conflict('40001')).toBe(false);
    });

    it('under a serializable transaction a real write conflict ends in a recognisable error, not a duplicate code', async () => {
      await seedCounter('SUSPENSION', OLD_YEAR, 0);
      const results = await Promise.allSettled(
        Array.from({ length: 6 }, () =>
          scratch.db.$transaction(
            (tx) => nextStayCode(tx, 'SUSPENSION', dateOnly('1999-01-01')),
            { isolationLevel: 'Serializable' },
          ),
        ),
      );
      const codes = results
        .filter(
          (r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled',
        )
        .map((r) => r.value);
      expect(new Set(codes).size).toBe(codes.length);
      expect(codes.length).toBeGreaterThanOrEqual(1);
      for (const failed of results.filter((r) => r.status === 'rejected')) {
        expect(isSerializationConflict(failed.reason)).toBe(true);
      }
      expect(await lastNumber('SUSPENSION', OLD_YEAR)).toBe(codes.length);
    });
  });

  describe('a group of codes at once (the Excel import)', () => {
    it('gives the numbers of each year in the order of the group, with no gap, and moves the counter once per year', async () => {
      await seedCounter('SUSPENSION', OLD_YEAR, 7);
      const codes = await scratch.db.$transaction((tx) =>
        nextStayCodes(tx, 'SUSPENSION', [
          dateOnly('1999-05-01'),
          dateOnly('2098-05-01'),
          dateOnly('1999-06-01'),
          dateOnly('2098-07-01'),
          dateOnly('1999-08-01'),
        ]),
      );
      expect(codes).toEqual([
        'TDC-1999-00008',
        'TDC-2098-00001',
        'TDC-1999-00009',
        'TDC-2098-00002',
        'TDC-1999-00010',
      ]);
      expect(await lastNumber('SUSPENSION', OLD_YEAR)).toBe(10);
      expect(await lastNumber('SUSPENSION', FAR_YEAR)).toBe(2);
      // The next single code follows the group.
      expect(await issue('SUSPENSION', dateOnly('1999-01-01'))).toBe(
        'TDC-1999-00011',
      );
    });

    it('takes its numbers back when the transaction rolls back', async () => {
      await seedCounter('DISCONTINUATION', OLD_YEAR, 3);
      await expect(
        scratch.db.$transaction(async (tx) => {
          await nextStayCodes(tx, 'DISCONTINUATION', [
            dateOnly('1999-01-01'),
            dateOnly('1999-01-02'),
          ]);
          throw new Error('rolled back');
        }),
      ).rejects.toThrow('rolled back');
      expect(await lastNumber('DISCONTINUATION', OLD_YEAR)).toBe(3);
    });

    it('gives nothing, and writes nothing, for an empty group', async () => {
      expect(
        await scratch.db.$transaction((tx) =>
          nextStayCodes(tx, 'SUSPENSION', []),
        ),
      ).toEqual([]);
      expect(await lastNumber('SUSPENSION', OLD_YEAR)).toBeNull();
    });
  });
});
