/**
 * The client of the routes of the stay registers (`backend/src/stay-register/stay-register.controller.ts`). An edit and
 * a delete carry `expectedUpdatedAt`, the entry's `updatedAt` as the screen read it; a stale one answers 409
 * `STAY_ENTRY_CHANGED`.
 */
import { api } from '@/lib/api';
import type {
  StayAttachableRecord,
  StayAttachInput,
  StayAttachResult,
  StayCreateInput,
  StayCreateResult,
  StayEntry,
  StayEntryDeletion,
  StayEntryDeletionImpact,
  StayEntryDetail,
  StayEligibleRecord,
  StayEligibleRecordsQuery,
  StayEntryFields,
  StayLimitationCommand,
  StayLimitationPreview,
  StayLimitationPreviewInput,
  StayListPage,
  StayListQuery,
  StayListStats,
  StayListStatsQuery,
  StayMergeComparison,
  StayMergeInput,
  StayMergeResult,
  StayPreviousManualLimitation,
  StayPreviousManualLimitationQuery,
  StayRecogniseExpiryInput,
  StayRecogniseExpiryResult,
  StayRestoreInput,
  StayRestoreNewRecordResult,
  StayRestoreCaseResult,
  StayRestoreResult,
} from './types';

const BASE = '/stay-register/entries';
const at = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

const LIMITATION = '/stay-register/limitation';

const data = <T>(response: { data: T }): T => response.data;

export const stayRegisterApi = {
  list: (query: StayListQuery) => api.get<StayListPage>(BASE, { params: query }).then(data),
  /** The numbers of the cards, each under the condition of the list (AC-04). */
  listStats: (query: StayListStatsQuery) => api.get<StayListStats>(`${BASE}/list-stats`, { params: query }).then(data),
  get: (id: string) => api.get<StayEntryDetail>(at(id)).then(data),
  create: (body: StayCreateInput) => api.post<StayCreateResult>(BASE, body).then(data),
  update: (id: string, body: StayEntryFields, expectedUpdatedAt: string) =>
    api.patch<StayEntry>(at(id), { ...body, expectedUpdatedAt }).then(data),
  deletionImpact: (id: string) => api.get<StayEntryDeletionImpact>(`${at(id)}/deletion-impact`).then(data),
  remove: (id: string, expectedUpdatedAt: string) =>
    api.delete<StayEntryDeletion>(at(id), { params: { expectedUpdatedAt } }).then(data),
  /** "Phục hồi" (S-06): a stale stamp answers 409 `STAY_ENTRY_CHANGED`. */
  restore: (id: string, body: StayRestoreInput) => api.post<StayRestoreResult>(`${at(id)}/restore`, body).then(data),
  /** "Phục hồi" of an entry about a case: restored at once, or the legal action drafted (AC-36, AC-91). */
  restoreCase: (id: string, body: StayRestoreInput) =>
    api.post<StayRestoreCaseResult>(`${at(id)}/restore`, body).then(data),
  /** "Tạo hồ sơ mới từ bản ghi này" (BR-17): restores an entry that has no record by making one; a stale stamp answers 409. */
  restoreNewRecord: (id: string, body: Omit<StayRestoreInput, 'chosenStatus'>) =>
    api.post<StayRestoreNewRecordResult>(`${at(id)}/restore-new-record`, body).then(data),
  /** The records an entry with no record may be attached to or merged into (AC-18): type-to-search. */
  attachableRecords: (id: string, q: string) =>
    api.get<{ items: StayAttachableRecord[] }>(`${at(id)}/attachable-records`, { params: q ? { q } : {} }).then(data),
  /** What a merge would do, cell by cell (AC-68): nothing is written. */
  mergeComparison: (id: string, recordId: string) =>
    api.get<StayMergeComparison>(`${at(id)}/merge-comparison`, { params: { recordId } }).then(data),
  /** "Gắn hồ sơ gốc" (AC-18): a stale stamp answers 409 `STAY_ENTRY_CHANGED`. */
  attach: (id: string, body: StayAttachInput) => api.post<StayAttachResult>(`${at(id)}/attach`, body).then(data),
  /** "Gộp" (AC-68): both stamps are the ones the comparison showed. */
  merge: (id: string, body: StayMergeInput) => api.post<StayMergeResult>(`${at(id)}/merge`, body).then(data),
  /** The records the register may take now, within what the person may change (AC-29): type-to-search. */
  eligibleRecords: (query: StayEligibleRecordsQuery) =>
    api.get<{ items: StayEligibleRecord[] }>('/stay-register/eligible-records', { params: query }).then(data),
  /** "Ghi nhận hết thời hiệu" (S-11, BR-12): a stale stamp answers 409 `STAY_ENTRY_CHANGED`. */
  recogniseExpiry: (id: string, body: StayRecogniseExpiryInput) =>
    api.post<StayRecogniseExpiryResult>(`${at(id)}/recognise-expiry`, body).then(data),
  /** The date the form shows while it is filled (AC-15): computed by the server's one rule, nothing is written. */
  previewLimitation: (body: StayLimitationPreviewInput) =>
    api.post<StayLimitationPreview>(`${LIMITATION}/preview`, body).then(data),
  /** The limitation set by hand the time before, for the dialog that suspends a record again to suggest (AC-123). */
  previousManualLimitation: ({ register, incidentId, caseId }: StayPreviousManualLimitationQuery) =>
    api
      .get<{ previousManualLimitation: StayPreviousManualLimitation | null }>(`${LIMITATION}/previous-manual`, {
        params: { register, ...(incidentId ? { incidentId } : { caseId }) },
      })
      .then(data),
  /** "Sửa tay", "Không áp dụng", "Tính lại theo quy tắc" (BR-09): a stale stamp answers 409 `STAY_ENTRY_CHANGED`. */
  adjustLimitation: (id: string, command: StayLimitationCommand) => {
    const { kind, ...body } = command;
    const route = { MANUAL: 'manual', NOT_APPLICABLE: 'not-applicable', RECOMPUTE: 'recompute' }[kind];
    return api.post<StayEntry>(`${at(id)}/limitation/${route}`, body).then(data);
  },
};

export const STAY_QUERY_KEYS = {
  all: ['stay-register'] as const,
  list: (query: StayListQuery) => ['stay-register', 'list', query] as const,
  stats: (query: StayListStatsQuery) => ['stay-register', 'stats', query] as const,
  detail: (id: string) => ['stay-register', 'detail', id] as const,
};
