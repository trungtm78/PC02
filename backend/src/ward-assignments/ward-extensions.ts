import { resultDueFrom } from './ward-review.rules';

/**
 * The extensions of a deadline still in force, oldest first. The history is only ever added to: an extension is a row
 * whose day is later, taking it back is a row that returns to the day before it. Reading the rows in order, each
 * return cancels the last extension still standing.
 */
export function standingExtensions<
  T extends { oldDueOn: Date | null; newDueOn: Date },
>(changesOldestFirst: readonly T[]): T[] {
  const standing: T[] = [];
  for (const change of changesOldestFirst) {
    const goesBack =
      change.oldDueOn !== null &&
      change.newDueOn.getTime() < change.oldDueOn.getTime();
    if (goesBack) standing.pop();
    else standing.push(change);
  }
  return standing;
}

/**
 * The day the deadline goes back to when its last extension is taken back, or null when none stands. The first one goes
 * back to the day the received day gives now: that day may have been corrected while the extension stood. (Unless it
 * would then be no step back at all: the day written before the extension.)
 */
export function dayBeforeExtension(
  row: { receivedOn: Date | null; resultDueOn: Date | null },
  changesOldestFirst: readonly { oldDueOn: Date | null; newDueOn: Date }[],
): Date | null {
  const standing = standingExtensions(changesOldestFirst);
  const before = standing.at(-1)?.oldDueOn ?? null;
  if (!before || !row.resultDueOn) return null;
  if (standing.length > 1 || !row.receivedOn) return before;
  const computed = resultDueFrom(row.receivedOn);
  return computed.getTime() < row.resultDueOn.getTime() ? computed : before;
}

/** How far one extension may reach: beyond this it is a slip of the keyboard (BH-128: 31/12/2099 was taken). */
export const MAX_EXTENSION_YEARS = 2;

export function extensionTooFar(from: Date, newDueOn: Date): boolean {
  const last = new Date(from);
  last.setUTCFullYear(last.getUTCFullYear() + MAX_EXTENSION_YEARS);
  return newDueOn.getTime() > last.getTime();
}
