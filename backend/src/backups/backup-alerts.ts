/**
 * When the backup system needs a human (the owner's plan, 03/12/2026). Pure: the scheduler gathers the facts, this
 * names the problems, and `decideNotice` says whether the admins are told now.
 */
export const BACKUP_ALERT_CODES = [
  'NO_RECENT_BACKUP',
  'LAST_BACKUP_FAILED',
  'DRILL_FAILED',
  'DRILL_STALE',
  'DISK_LOW',
] as const;
export type BackupAlertCode = (typeof BACKUP_ALERT_CODES)[number];

const HOUR_MS = 60 * 60 * 1000;
export const MAX_BACKUP_AGE_HOURS = 26;
export const MAX_DRILL_AGE_DAYS = 8;
export const MIN_DISK_FREE_RATIO = 0.15;
/** A problem that persists is told again after this long, but only the ones that need daily attention. */
const REPEAT_AFTER_HOURS = 20;
const REPEATED_DAILY: readonly BackupAlertCode[] = ['NO_RECENT_BACKUP'];

export interface BackupHealthInput {
  now: Date;
  firstSucceededAt: Date | null;
  lastSucceededAt: Date | null;
  lastFinishedRunStatus: 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | null;
  lastDrill: {
    status: 'RUNNING' | 'PASSED' | 'FAILED';
    finishedAt: Date | null;
  } | null;
  lastPassedDrillAt: Date | null;
  diskFreeRatio: number | null;
}

export function evaluateBackupHealth(
  input: BackupHealthInput,
): BackupAlertCode[] {
  const { now } = input;
  const codes: BackupAlertCode[] = [];
  const ageMs = (at: Date) => now.getTime() - at.getTime();
  if (
    !input.lastSucceededAt ||
    ageMs(input.lastSucceededAt) > MAX_BACKUP_AGE_HOURS * HOUR_MS
  )
    codes.push('NO_RECENT_BACKUP');
  if (input.lastFinishedRunStatus === 'FAILED')
    codes.push('LAST_BACKUP_FAILED');
  if (input.lastDrill?.status === 'FAILED') codes.push('DRILL_FAILED');
  const drillWindowMs = MAX_DRILL_AGE_DAYS * 24 * HOUR_MS;
  const backupsOldEnough =
    input.firstSucceededAt !== null &&
    ageMs(input.firstSucceededAt) > drillWindowMs;
  if (
    backupsOldEnough &&
    (!input.lastPassedDrillAt || ageMs(input.lastPassedDrillAt) > drillWindowMs)
  )
    codes.push('DRILL_STALE');
  if (input.diskFreeRatio !== null && input.diskFreeRatio < MIN_DISK_FREE_RATIO)
    codes.push('DISK_LOW');
  return codes;
}

export type BackupNotice =
  | { kind: 'PROBLEM'; newCodes: BackupAlertCode[] }
  | { kind: 'RECOVERED'; newCodes: [] };

export function decideNotice(
  previous: readonly string[],
  current: readonly BackupAlertCode[],
  lastNotifiedAt: Date | null,
  now: Date,
): BackupNotice | null {
  if (current.length === 0)
    return previous.length > 0 ? { kind: 'RECOVERED', newCodes: [] } : null;
  const fresh = current.filter((c) => !previous.includes(c));
  if (fresh.length > 0) return { kind: 'PROBLEM', newCodes: fresh };
  const due =
    !lastNotifiedAt ||
    now.getTime() - lastNotifiedAt.getTime() >= REPEAT_AFTER_HOURS * HOUR_MS;
  const daily = current.filter((c) => REPEATED_DAILY.includes(c));
  return due && daily.length > 0 ? { kind: 'PROBLEM', newCodes: daily } : null;
}
