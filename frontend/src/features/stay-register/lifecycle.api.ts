/**
 * The client of the operations that end or take back a state of an entry (`stay-lifecycle.service.ts`,
 * `stay-correction.controller.ts` of the server): archive and unarchive, undo a restoration, undo a recorded expiry,
 * un-merge, close by reconciliation, delete with data. Every command carries `expectedUpdatedAt`, the entry's
 * `updatedAt` as the screen read it; a stale one answers 409 `STAY_ENTRY_CHANGED`.
 */
import { api } from '@/lib/api';
import type { StayRegisterKind } from '@/shared/enums/generated';
import type { StayBulkItem, StayBulkRefusal } from './bulk.api';

const BASE = '/stay-register/entries';
const at = (id: string) => `${BASE}/${encodeURIComponent(id)}`;
const data = <T>(response: { data: T }): T => response.data;

/** The rows that go with an entry deleted with its data: counts only. */
export interface StayEntryDataCounts {
  accusedCount: number;
  reviewCount: number;
  changeCount: number;
  importRowCount: number;
  alertCount: number;
}

/** Another entry of the chain "Tạm đình chỉ → Đình chỉ" of the entry, which is deleted with it (AC-72). */
export interface StayLinkedEntry {
  id: string;
  code: string;
  register: StayRegisterKind;
  status: string;
  updatedAt: string;
}

/**
 * What the confirmation of a delete with data names, with the stamps the delete must then carry. The counts are those of
 * every entry that goes.
 */
export interface StayEntryDataDeletionImpact extends StayEntryDataCounts {
  id: string;
  code: string;
  status: string;
  updatedAt: string;
  /** Left out when the entry goes alone. */
  linked?: StayLinkedEntry[];
}

export interface StayEntryDataDeletion extends StayEntryDataCounts {
  id: string;
  code: string;
}

export interface StayBulkArchiveResult {
  archived: { id: string; code: string }[];
  refused: StayBulkRefusal[];
}

export interface StayBulkUnarchiveResult {
  unarchived: { id: string; code: string }[];
  refused: StayBulkRefusal[];
}

/** The body of the four corrections: the stamp and the reason (required, BR-35). */
export interface StayCorrectionInput {
  expectedUpdatedAt: string;
  reason: string;
}

export const stayLifecycleApi = {
  archive: (id: string, expectedUpdatedAt: string) => api.post(`${at(id)}/archive`, { expectedUpdatedAt }).then(data),
  unarchive: (id: string, expectedUpdatedAt: string) =>
    api.post(`${at(id)}/unarchive`, { expectedUpdatedAt }).then(data),
  archiveMany: (items: StayBulkItem[]) =>
    api.post<StayBulkArchiveResult>('/stay-register/bulk/archive', { items }).then(data),
  unarchiveMany: (items: StayBulkItem[]) =>
    api.post<StayBulkUnarchiveResult>('/stay-register/bulk/unarchive', { items }).then(data),
  /** What a delete with data would take away (AC-72): nothing is written. */
  purgeImpact: (id: string) => api.get<StayEntryDataDeletionImpact>(`${at(id)}/deletion-with-data-impact`).then(data),
  /** "Xoá kèm dữ liệu" (ADMIN): the code typed back is the confirmation. */
  purge: (id: string, body: { confirmCode: string; expectedUpdatedAt: string; linked?: StayBulkItem[] }) =>
    api.delete<StayEntryDataDeletion>(`${at(id)}/with-data`, { data: body }).then(data),
  undoRestore: (id: string, body: StayCorrectionInput) => api.post(`${at(id)}/undo-restore`, body).then(data),
  undoExpiry: (id: string, body: StayCorrectionInput) => api.post(`${at(id)}/undo-expiry`, body).then(data),
  unmerge: (id: string, body: StayCorrectionInput) => api.post(`${at(id)}/unmerge`, body).then(data),
  reconcile: (id: string, body: StayCorrectionInput) => api.post(`${at(id)}/reconcile`, body).then(data),
};
