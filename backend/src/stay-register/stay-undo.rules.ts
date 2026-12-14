import {
  StayEntryStatus,
  type IncidentStatus,
  type KetQuaPhucHoiVuViec,
  type StayEntry,
  type StayRecordKind,
} from '@prisma/client';
import { ngayVN } from '../common/utils/thoi-gian-vn.util';
import { StayRuleError } from './stay-errors';
import { STAY_ERROR } from './stay-register.codes';
import type { RecordColumns } from './stay-limitation.service';

/**
 * What it takes to take back a restoration or a recorded expiry (BR-35, AC-102, L5 step 6, L6 step 7), as pure rules:
 * no database and no clock of their own. The services that undo ask these and then write; so does the list, to say
 * which rows offer the button. The `recordSnapshot` the door keeps on the entry at the ending is what is read here.
 */

/** Which of the two endings is taken back. */
export type UndoKind = 'RESTORE' | 'RECORD_EXPIRY';

/** The record before a restoration, as the door kept it (`StayRegisterService.restoreIncident`). Dates as ISO strings. */
export interface RestoreSnapshot {
  action: 'RESTORE';
  status: IncidentStatus;
  deadline: string | null;
  /** False when the incident's processing flow keeps its deadline: the register did not write it (BR-30). */
  deadlineWritten: boolean;
  deadlineRuleVersionId: string | null;
  columns: {
    soQuyetDinhPhucHoiVV: string | null;
    ngayPhucHoiVV: string | null;
    ketQuaPhucHoiVuViec: KetQuaPhucHoiVuViec | null;
    ngayGiaiQuyet: string | null;
  };
  /** The status the incident went back to: the undo finds it still there, or the incident has moved on. */
  restoredTo: IncidentStatus;
  /** The marker row, then the row of the status before. */
  historyIds: [string, string];
  requestKey: string | null;
}

/** The record before an expiry was recorded. An entry with no record keeps no more than who continues it. */
export interface ExpirySnapshot {
  action: 'RECORD_EXPIRY';
  recordKind: StayRecordKind;
  /** The status of the incident before; none for an entry with no record. */
  status: IncidentStatus | null;
  deadline: string | null;
  columns: { ngayGiaiQuyet: string | null };
  /** The expiry status the incident went to. */
  recordedAs: IncidentStatus | null;
  /** The rows of the status history the recording wrote. */
  historyIds: string[];
  /** The discontinuation entry that continues the one ended (a case entry with no record). */
  continuedById: string | null;
  requestKey: string | null;
}

export type UndoSnapshot = RestoreSnapshot | ExpirySnapshot;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The snapshot of an entry, or `null` when it has none that says how it ended (an entry loaded from older data). */
export function undoSnapshotOf(
  entry: Pick<StayEntry, 'recordSnapshot'>,
): UndoSnapshot | null {
  const snapshot: unknown = entry.recordSnapshot;
  if (!isObject(snapshot)) return null;
  if (snapshot.action === 'RESTORE')
    return snapshot as unknown as RestoreSnapshot;
  if (snapshot.action === 'RECORD_EXPIRY')
    return snapshot as unknown as ExpirySnapshot;
  return null;
}

/** The statuses an entry ends in by each ending. */
const ENDED_BY: Record<UndoKind, readonly StayEntryStatus[]> = {
  RESTORE: [StayEntryStatus.RESTORED],
  RECORD_EXPIRY: [
    StayEntryStatus.EXPIRED,
    StayEntryStatus.MOVED_TO_DISCONTINUATION,
  ],
};

/** Whether an entry in `status` is one that ended by `kind`. */
export function endedBy(kind: UndoKind, status: StayEntryStatus): boolean {
  return ENDED_BY[kind].includes(status);
}

/** Nothing to take back: the entry is in a status no ending put it in, or kept no record of its ending (the one place that code is raised). */
export function refuseNothingToUndo(status: StayEntryStatus): never {
  throw new StayRuleError(STAY_ERROR.UNDO_NOTHING_TO_UNDO, { status });
}

/**
 * The snapshot of an entry that ended by `kind`, else `UNDO_NOTHING_TO_UNDO` naming its status: an entry that ended
 * another way, or whose ending left no snapshot, has nothing this command puts back.
 */
export function assertUndoable(
  entry: Pick<StayEntry, 'status' | 'recordSnapshot'>,
  kind: UndoKind,
): UndoSnapshot {
  const snapshot = undoSnapshotOf(entry);
  if (
    snapshot === null ||
    snapshot.action !== kind ||
    !endedBy(kind, entry.status)
  )
    refuseNothingToUndo(entry.status);
  return snapshot;
}

const DAY_MS = 86_400_000;

/**
 * Whole days from the day the entry ended to today, both read as calendar days in Việt Nam (so an ending late on the
 * 3rd is 1 day old at ten past midnight of the 4th, whatever the server's own zone is).
 */
export function daysSinceEnding(endedAt: Date, now: Date): number {
  const ended = Date.parse(`${ngayVN(endedAt)}T00:00:00.000Z`);
  const today = Date.parse(`${ngayVN(now)}T00:00:00.000Z`);
  return Math.round((today - ended) / DAY_MS);
}

/**
 * The seventh day since the ending can still be taken back, the eighth cannot (AC-102). An ending that has no date
 * cannot be placed in the window.
 */
export function assertUndoWindow(
  entry: Pick<StayEntry, 'status' | 'endedAt'>,
  now: Date,
  windowDays: number,
): void {
  if (entry.endedAt === null) refuseNothingToUndo(entry.status);
  if (daysSinceEnding(entry.endedAt, now) > windowDays)
    throw new StayRuleError(STAY_ERROR.UNDO_WINDOW_PASSED, {
      endedOn: ngayVN(entry.endedAt),
      days: windowDays,
    });
}

/** Whether the window has not passed: the same question as `assertUndoWindow`, for a row that only says "offered". */
export function withinUndoWindow(
  endedAt: Date | null,
  now: Date,
  windowDays: number,
): boolean {
  return endedAt !== null && daysSinceEnding(endedAt, now) <= windowDays;
}

/**
 * The incident has moved on when it is no longer in the status the ending left it in, or when a later row of its status
 * history says somebody changed it since (the newest row is not one of those the ending wrote).
 */
export function recordMovedOn(input: {
  recordStatus: string;
  endedWith: string;
  newestHistoryId: string | null;
  historyIds: readonly string[];
}): boolean {
  return (
    input.recordStatus !== input.endedWith ||
    (input.newestHistoryId !== null &&
      !input.historyIds.includes(input.newestHistoryId))
  );
}

/** The refusal of a record that moved on, naming the status it is in (the one place that code is raised). */
export function refuseMovedOn(recordStatus: string): never {
  throw new StayRuleError(STAY_ERROR.UNDO_RECORD_MOVED_ON, {
    status: recordStatus,
  });
}

/** The refusal of an entry of a case: it is taken back by a new legal action (the one place that code is raised). */
export function refuseCaseEntry(recordKind: string): never {
  throw new StayRuleError(STAY_ERROR.UNDO_NEEDS_LEGAL_ACTION, { recordKind });
}

// ── Un-merge (BR-16, AC-68) ─────────────────────────────────────────────────────────────────────────────────────────

/** What the merge kept on the entry merged in (version 1, written by `StayLinkService.merge`): days as `YYYY-MM-DD`. */
export interface MergeSnapshot {
  version: 1;
  targetId: string;
  targetCode: string;
  record: { kind: StayRecordKind; id: string; code: string };
  target: {
    before: Record<string, unknown>;
    after: Record<string, unknown>;
    /** The stamp the target carried right after the merge: "Bỏ gộp" works only while it still does (BR-16). */
    updatedAt: string;
  };
  accusedCopied: { id: string; fullName: string; birthYear: number | null }[];
  /** The columns of the record as the merge found them and as it left them; "after" is what "Bỏ gộp" compares. */
  recordBefore: RecordColumns;
  recordAfter?: RecordColumns;
}

/** The merge snapshot of an entry, or `null` when it has none of a version this code knows. */
export function mergeSnapshotOf(
  entry: Pick<StayEntry, 'mergeSnapshot'>,
): MergeSnapshot | null {
  const snapshot: unknown = entry.mergeSnapshot;
  if (!isObject(snapshot) || snapshot.version !== 1) return null;
  if (
    typeof snapshot.targetId !== 'string' ||
    !isObject(snapshot.record) ||
    !isObject(snapshot.target) ||
    !isObject(snapshot.target.before) ||
    !isObject(snapshot.target.after) ||
    typeof snapshot.target.updatedAt !== 'string' ||
    !Array.isArray(snapshot.accusedCopied)
  )
    return null;
  return snapshot as unknown as MergeSnapshot;
}

/** A cell as the snapshot keeps it: a day as `YYYY-MM-DD`, nothing as `null`. */
export function snapshotCell(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value;
}

/** A cell kept in the snapshot, as the column takes it back: a day for a column that holds one now. */
export function cellFromSnapshot(kept: unknown, current: unknown): unknown {
  if (kept === null || kept === undefined) return null;
  return current instanceof Date && typeof kept === 'string'
    ? new Date(`${kept}T00:00:00.000Z`)
    : kept;
}

/**
 * The cells of the target that are not as the merge left them: those the snapshot named, whose value differs now. A
 * person or a process changed them since, and putting the old value back would write over that work.
 */
export function cellsChangedSince(
  snapshot: Pick<MergeSnapshot, 'target'>,
  target: Record<string, unknown>,
): string[] {
  return Object.keys(snapshot.target.after).filter(
    (cell) =>
      JSON.stringify(snapshotCell(target[cell])) !==
      JSON.stringify(snapshot.target.after[cell]),
  );
}

/**
 * The target of the merge is no longer as the merge left it: refused, naming the cells that changed (one detail each), or
 * the status it is in when none did (the one place that code is raised).
 */
export function refuseUnmergeTargetChanged(
  cells: readonly string[],
  status: StayEntryStatus,
): never {
  throw new StayRuleError(
    STAY_ERROR.UNMERGE_TARGET_CHANGED,
    ...(cells.length > 0 ? cells.map((field) => ({ field })) : [{ status }]),
  );
}
