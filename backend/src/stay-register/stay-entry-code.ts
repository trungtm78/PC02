import type { Prisma, StayRegisterKind } from '@prisma/client';
import { phanNgayVN } from '../common/utils/thoi-gian-vn.util';

/**
 * The code of a register entry (SPEC BR-25, K-07): `TDC-<year>-<5 digits>` for the suspension register and
 * `DC-<year>-<5 digits>` for the discontinuation register.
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
 * The year the code carries: the calendar year of the decision date (the column is date-only, midnight UTC of the
 * day, so the UTC year IS the calendar year); the year of creation on the Vietnam calendar when there is none.
 */
function codeYear(decisionDate: Date | null | undefined, now: Date): number {
  if (decisionDate == null) {
    const today = phanNgayVN(now);
    if (!today) throw new Error('STAY_CODE_DATE_INVALID');
    return today.nam;
  }
  if (Number.isNaN(decisionDate.getTime())) {
    throw new Error('STAY_CODE_DATE_INVALID');
  }
  return decisionDate.getUTCFullYear();
}

/**
 * Gives the next code of `register` for the year of `decisionDate`, inside the caller's transaction `tx`.
 *
 * One atomic `INSERT … ON CONFLICT (register, year) DO UPDATE … RETURNING`: the first call of a (register, year)
 * makes the row at 1, the next ones add 1 under the row lock. The statement runs under a savepoint, so a lost
 * serialization conflict or deadlock is tried again (up to `MAX_ATTEMPTS`) without losing the caller's transaction;
 * under READ COMMITTED (the default) the second attempt reads the committed row and succeeds. Under REPEATABLE READ or
 * SERIALIZABLE the snapshot is fixed, the conflict returns, and the error surfaces: the caller runs the whole
 * transaction again (`isSerializationConflict` tells it when).
 *
 * @param now the clock, only to date an entry that has no decision date (default: the machine clock).
 */
export async function nextStayCode(
  tx: Prisma.TransactionClient,
  register: StayRegisterKind,
  decisionDate: Date | null | undefined,
  now: Date = new Date(),
): Promise<string> {
  const year = codeYear(decisionDate, now);

  for (let attempt = 1; ; attempt++) {
    await tx.$executeRawUnsafe('SAVEPOINT stay_code_counter');
    try {
      const rows = await tx.$queryRaw<Array<{ lastNumber: number }>>`
        INSERT INTO "stay_code_counters" ("id", "register", "year", "lastNumber", "updatedAt")
        VALUES (gen_random_uuid()::text, ${register}::"StayRegisterKind", ${year}, 1, NOW())
        ON CONFLICT ("register", "year")
        DO UPDATE SET "lastNumber" = "stay_code_counters"."lastNumber" + 1, "updatedAt" = NOW()
        RETURNING "lastNumber"`;
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT stay_code_counter');
      const number = String(rows[0].lastNumber).padStart(NUMBER_DIGITS, '0');
      return `${PREFIX[register]}-${year}-${number}`;
    } catch (error) {
      if (!isSerializationConflict(error) || attempt >= MAX_ATTEMPTS) {
        throw error;
      }
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT stay_code_counter');
    }
  }
}
