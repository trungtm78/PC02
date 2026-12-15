/**
 * Which local backup runs the retention rule removes (the owner's plan, 03/12/2026):
 *  - DAILY: the 7 newest, plus the first run of every week (Viet Nam time, weeks start on Monday) while it is at most
 *    28 days old;
 *  - MANUAL: 30 days;
 *  - the newest successful run is never removed, however old: a backup system must never prune itself to nothing.
 * Only successful runs whose files are still on disk are candidates (failed and cancelled runs leave no files).
 */
export interface RetainableRun {
  id: string;
  kind: 'DAILY' | 'MANUAL';
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  startedAt: Date;
  localPrunedAt: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
export const KEEP_NEWEST_DAILY = 7;
export const KEEP_WEEKLY_DAYS = 28;
export const KEEP_MANUAL_DAYS = 30;

/** Monday (Viet Nam calendar) of the week of an instant, as `YYYY-MM-DD`. */
export function vnWeekKey(at: Date): string {
  const vn = new Date(at.getTime() + VN_OFFSET_MS);
  const weekday = (vn.getUTCDay() + 6) % 7; // Monday = 0
  const monday = new Date(
    Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() - weekday),
  );
  return monday.toISOString().slice(0, 10);
}

export function localRunsToPrune(
  runs: readonly RetainableRun[],
  now: Date,
): string[] {
  const live = runs.filter((r) => r.status === 'SUCCEEDED' && !r.localPrunedAt);
  if (live.length === 0) return [];
  const newestFirst = [...live].sort(
    (a, b) => b.startedAt.getTime() - a.startedAt.getTime(),
  );
  const keep = new Set<string>([newestFirst[0].id]);

  const dailies = newestFirst.filter((r) => r.kind === 'DAILY');
  for (const r of dailies.slice(0, KEEP_NEWEST_DAILY)) keep.add(r.id);
  const firstOfWeek = new Map<string, RetainableRun>();
  for (const r of dailies) {
    const key = vnWeekKey(r.startedAt);
    const seen = firstOfWeek.get(key);
    if (!seen || r.startedAt < seen.startedAt) firstOfWeek.set(key, r);
  }
  for (const r of firstOfWeek.values()) {
    if (now.getTime() - r.startedAt.getTime() <= KEEP_WEEKLY_DAYS * DAY_MS)
      keep.add(r.id);
  }
  for (const r of newestFirst) {
    if (
      r.kind === 'MANUAL' &&
      now.getTime() - r.startedAt.getTime() <= KEEP_MANUAL_DAYS * DAY_MS
    )
      keep.add(r.id);
  }
  return newestFirst
    .filter((r) => !keep.has(r.id))
    .map((r) => r.id)
    .reverse();
}
