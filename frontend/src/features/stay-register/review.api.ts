/**
 * The client of the reviews of a register entry (`backend/src/stay-register/stay-review.service.ts`): the rows of one
 * entry, "Ghi nhận rà soát" of one entry or of several rows of the list at once, and "Đính chính". A review row has no
 * edit and no delete route: it is add-only (BR-13), a wrong one is corrected by a new row that names it.
 */
import { api } from '@/lib/api';
import type { StayReviewPeriod } from '@/shared/enums/generated';

/** One row of the tab "Rà soát", newest first. */
export interface StayReviewItem {
  id: string;
  entryId: string;
  /** A calendar day, midnight UTC. */
  reviewedOn: string;
  period: StayReviewPeriod;
  conclusion: { id: string; name: string } | null;
  content: string | null;
  /** Set on a correction: the row it strikes through. */
  correctsReviewId: string | null;
  createdBy: { id: string; firstName: string | null; lastName: string | null; username: string };
  createdAt: string;
  /** Another row corrects this one: it is shown struck through and counts for nothing. */
  corrected: boolean;
}

export interface StayReviewHistory {
  items: StayReviewItem[];
  /** The date of the latest review that counts, and the flag "Quá kỳ rà soát" (BR-13). */
  lastReviewedOn: string | null;
  overdue: boolean;
}

/** What the dialog writes: the same review for one entry or for every ticked row. */
export interface StayReviewInput {
  /** `YYYY-MM-DD`. */
  reviewedOn: string;
  period: StayReviewPeriod;
  conclusionId: string;
  content: string;
}

export interface StayReviewResult {
  review: StayReviewItem;
  /** The stamp of the entry after this command. */
  updatedAt: string;
  lastReviewedOn: string | null;
  overdue: boolean;
}

export interface StayBulkReviewRow {
  id: string;
  expectedUpdatedAt: string;
}

export interface StayBulkReviewResult {
  reviewed: { id: string; code: string; reviewId: string; updatedAt: string; lastReviewedOn: string | null; overdue: boolean }[];
  refused: { id: string; code: string; details: Record<string, unknown>[] }[];
}

/** The most rows one command takes (`STAY_BULK_MAX_ITEMS` of the server): the dialog sends a larger selection in turns. */
export const STAY_BULK_REVIEW_MAX_ROWS = 100;

const at = (id: string) => `/stay-register/entries/${encodeURIComponent(id)}/reviews`;
const data = <T>(response: { data: T }): T => response.data;

export const stayReviewApi = {
  history: (entryId: string) => api.get<StayReviewHistory>(at(entryId)).then(data),
  record: (entryId: string, body: StayReviewInput, expectedUpdatedAt: string) =>
    api.post<StayReviewResult>(at(entryId), { ...body, expectedUpdatedAt }).then(data),
  correct: (entryId: string, reviewId: string, content: string, expectedUpdatedAt: string) =>
    api
      .post<StayReviewResult>(`${at(entryId)}/${encodeURIComponent(reviewId)}/correction`, { content, expectedUpdatedAt })
      .then(data),
  recordMany: (items: StayBulkReviewRow[], body: StayReviewInput) =>
    api.post<StayBulkReviewResult>('/stay-register/reviews/bulk', { ...body, items }).then(data),
};

export const STAY_REVIEW_QUERY_KEYS = {
  history: (entryId: string) => ['stay-register', 'reviews', entryId] as const,
};
