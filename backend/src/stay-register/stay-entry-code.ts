import type { Prisma, StayRegisterKind } from '@prisma/client';
import { readNumberingYearStart } from '../document-numbers/numbering-year-setting';
import {
  numberingYear,
  type YearStart,
} from '../document-numbers/period-key.util';

/**
 * The code of a register entry (SPEC BR-25, K-07): `TDC-<year>-<5 digits>` for the suspension register and
 * `DC-<year>-<5 digits>` for the discontinuation register. The year is the NUMBERING year of the unit, which begins on
 * the day the setting `NAM_DANH_SO_BAT_DAU` says, like every other number (15/12 by the owner's order, 16/12/2026):
 * a decision of 20/12/2026 gives `TDC-2027-…`; with 01/01 it is the calendar year.
 *
 * The number comes from the register's OWN counter (`stay_code_counters`, one row per register and year), never from
 * the document-number engine and never from the entries that exist: a number given is not given again when its entry is
 * deleted. The counter is moved up inside the transaction of the command that creates the entry, so a command that
 * rolls back takes its number back with it (no hole), and two commands at the same time wait on the one counter row.
 */
const PREFIX: Record<StayRegisterKind, string> = {
  SUSPENSION: 'TDC',
  DISCONTINUATION: 'DC',
};

/** Digits of the number part; a counter past 99999 keeps growing a digit instead of wrapping. */
const NUMBER_DIGITS = 5;

/** How many times a statement that lost a serialization conflict or a deadlock is tried before it surfaces. */
const MAX_ATTEMPTS = 3;

const CONFLICT_CODES = new Set(['P2034', '40001', '40P01']);

/**
 * True for the errors a transaction may be run again after: a serialization failure (40001), a deadlock (40P01), or
 * the Prisma code of either (P2034), however the driver wraps the Postgres code.
 */
export function isSerializationConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, meta, cause } = error as {
    code?: unknown;
    meta?: {
      code?: unknown;
      driverAdapterError?: { cause?: { originalCode?: unknown } };
    };
    cause?: { originalCode?: unknown };
  };
  return [
    code,
    meta?.code,
    meta?.driverAdapterError?.cause?.originalCode,
    cause?.originalCode,
  ].some(
    (candidate) =>
      typeof candidate === 'string' && CONFLICT_CODES.has(candidate),
  );
}

/**
 * The year the code carries: the numbering year (from the setting's start day) of the decision date, or of the day of
 * creation on
 * the Vietnam calendar when there is none. The decision column is date-only (midnight UTC of the day, 07:00 in
 * Vietnam), so reading it on the Vietnam calendar keeps its day.
 */
function codeYear(
  decisionDate: Date | null | undefined,
  now: Date,
  yearStartsOn: YearStart | undefined,
): number {
  const day = decisionDate ?? now;
  if (Number.isNaN(day.getTime())) throw new Error('STAY_CODE_DATE_INVALID');
  return numberingYear(day, yearStartsOn);
}

/**
 * Moves the counter of (`register`, `year`) up by `count` and returns the last number now given, inside the caller's
 * transaction. One atomic `INSERT … ON CONFLICT (register, year) DO UPDATE … RETURNING`, under a savepoint so that a
 * lost serialization conflict or deadlock is tried again (up to `MAX_ATTEMPTS`) without losing the caller's transaction.
 * The numbers given are `last - count + 1 … last`.
 */
async function takeNumbers(
  tx: Prisma.TransactionClient,
  register: StayRegisterKind,
  year: number,
  count: number,
): Promise<number> {
  for (let attempt = 1; ; attempt++) {
    await tx.$executeRawUnsafe('SAVEPOINT stay_code_counter');
    try {
      const rows = await tx.$queryRaw<Array<{ lastNumber: number }>>`
        INSERT INTO "stay_code_counters" ("id", "register", "year", "lastNumber", "updatedAt")
        VALUES (gen_random_uuid()::text, ${register}::"StayRegisterKind", ${year}, ${count}::int, NOW())
        ON CONFLICT ("register", "year")
        DO UPDATE SET "lastNumber" = "stay_code_counters"."lastNumber" + ${count}::int, "updatedAt" = NOW()
        RETURNING "lastNumber"`;
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT stay_code_counter');
      return rows[0].lastNumber;
    } catch (error) {
      if (!isSerializationConflict(error) || attempt >= MAX_ATTEMPTS) {
        throw error;
      }
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT stay_code_counter');
    }
  }
}

const codeOf = (register: StayRegisterKind, year: number, number: number) =>
  `${PREFIX[register]}-${year}-${String(number).padStart(NUMBER_DIGITS, '0')}`;

/**
 * Gives the next code of `register` for the year of `decisionDate`, inside the caller's transaction `tx`.
 *
 * The first call of a (register, year) makes the row at 1, the next ones add 1 under the row lock (see `takeNumbers`).
 * Under REPEATABLE READ or SERIALIZABLE the snapshot is fixed, the conflict returns, and the error surfaces: the caller
 * runs the whole transaction again (`isSerializationConflict` tells it when).
 *
 * @param now the clock, only to date an entry that has no decision date (default: the machine clock).
 */
export async function nextStayCode(
  tx: Prisma.TransactionClient,
  register: StayRegisterKind,
  decisionDate: Date | null | undefined,
  now: Date = new Date(),
): Promise<string> {
  const year = codeYear(decisionDate, now, await readNumberingYearStart(tx));
  return codeOf(register, year, await takeNumbers(tx, register, year, 1));
}

/**
 * The codes of a whole group of entries at once (the Excel import): one statement per year instead of one per entry.
 * `decisionDates` is the group in the order it will be written; the code of each is returned in that order, and within a
 * year the numbers follow that order without a gap. The numbers are taken inside the caller's transaction, so a
 * transaction that rolls back takes them back with it.
 */
export async function nextStayCodes(
  tx: Prisma.TransactionClient,
  register: StayRegisterKind,
  decisionDates: ReadonlyArray<Date | null | undefined>,
  now: Date = new Date(),
): Promise<string[]> {
  const yearStartsOn = await readNumberingYearStart(tx);
  const years = decisionDates.map((date) => codeYear(date, now, yearStartsOn));
  const wanted = new Map<number, number>();
  for (const year of years) wanted.set(year, (wanted.get(year) ?? 0) + 1);
  // Years in ascending order: two groups at the same moment meet the counter rows in the same order.
  const next = new Map<number, number>();
  for (const year of [...wanted.keys()].sort((a, b) => a - b)) {
    const count = wanted.get(year) as number;
    next.set(year, (await takeNumbers(tx, register, year, count)) - count + 1);
  }
  return years.map((year) => {
    const number = next.get(year) as number;
    next.set(year, number + 1);
    return codeOf(register, year, number);
  });
}
