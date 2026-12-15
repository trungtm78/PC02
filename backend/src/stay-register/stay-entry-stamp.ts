import type { StayEntry } from '@prisma/client';
import { STAY_ERROR } from './stay-register.codes';
import { StayRuleError } from './stay-errors';

/**
 * BR-20, E-08: the entry a person acted on is the one stored. Its own module so that the commands of the register and
 * its door give the same answer, "Bản ghi đã thay đổi", from one place.
 */

/** 409 with the stamp stored now: the entry is not the one the person acted on (the one place that code is raised). */
export function refuseChangedEntry(entry: Pick<StayEntry, 'updatedAt'>): never {
  throw new StayRuleError(STAY_ERROR.ENTRY_CHANGED, {
    updatedAt: entry.updatedAt.toISOString(),
  });
}

/** The entry the person acted on is the one stored, else 409 with the stamp stored now. */
export function assertSameStamp(
  entry: Pick<StayEntry, 'updatedAt'>,
  expected: string | Date,
): void {
  if (new Date(expected).getTime() !== entry.updatedAt.getTime())
    refuseChangedEntry(entry);
}

/** The same, for a command where the stamp may be left out (not compared then). */
export function assertEntryUnchanged(
  entry: Pick<StayEntry, 'updatedAt'>,
  expected: string | Date | null | undefined,
): void {
  if (expected === null || expected === undefined) return;
  assertSameStamp(entry, expected);
}
