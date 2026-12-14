/**
 * The client of the history of a register entry (`GET /stay-register/entries/:id/history`, `backend/src/stay-register/
 * stay-history.ts`): one row per change, newest first, with the person and the time. A row has no edit and no delete:
 * the history is the record of what was done (BR-24), its only other half is the audit trail an administrator reads.
 */
import { api } from '@/lib/api';

/** The kinds of a row (`STAY_CHANGE_KIND` of the server). WIRE FORMAT: the tab words each one. */
export type StayChangeKind =
  | 'CREATE'
  | 'RESTORE'
  | 'CONFIRM_EXPIRY'
  | 'CLEAR_EXPIRY'
  | 'RECORD_EXPIRY'
  | 'MOVE_TO_DISCONTINUATION'
  | 'ARCHIVE'
  | 'UNARCHIVE'
  | 'ATTACH'
  | 'MERGE'
  | 'UNMERGE'
  | 'UNDO_RESTORE'
  | 'UNDO_EXPIRY'
  | 'RECONCILE'
  | 'UPDATE'
  | 'ACCUSED_ADDED_BY_IMPORT'
  | 'ACCUSED_UPDATED'
  | 'REVIEW'
  | 'REVIEW_CORRECTION';

export interface StayHistoryItem {
  id: string;
  /** A kind the screen does not know (a newer server) is worded in general, never shown as its code. */
  kind: StayChangeKind | string;
  /** The instant of the change. */
  at: string;
  by: { id: string; firstName: string | null; lastName: string | null; username: string };
  /** The cell an `UPDATE` row changed. */
  field: string | null;
  oldValue: unknown;
  newValue: unknown;
  reason: string | null;
  /** A cell this person may not read changed: the row names it and gives no value (BR-18). */
  restricted: boolean;
}

export interface StayHistory {
  items: StayHistoryItem[];
  /** More rows exist than the server gives (the most recent are here). */
  truncated: boolean;
}

/** The most rows the server gives (`STAY_HISTORY_MAX`): the latest ones. */
export const STAY_HISTORY_MAX = 500;

const at = (id: string) => `/stay-register/entries/${encodeURIComponent(id)}/history`;

export const stayHistoryApi = {
  get: (entryId: string) => api.get<StayHistory>(at(entryId)).then((response) => response.data),
};

export const STAY_HISTORY_QUERY_KEYS = {
  /** The stamp of the entry is part of the key: every save moves it, and the tab reads the history again. */
  of: (entryId: string, updatedAt: string) => ['stay-register', 'history', entryId, updatedAt] as const,
};
