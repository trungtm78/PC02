/**
 * The client of the commands on several rows of the list at once (`backend/src/stay-register/stay-bulk.controller.ts`).
 * Each row travels with the stamp the list read it with, as a single delete does; the answer says which rows were done
 * and, for each one that was not, the CODE of why (the sentence is the screen's).
 */
import { api } from '@/lib/api';

export interface StayBulkItem {
  id: string;
  expectedUpdatedAt: string;
}

export interface StayBulkRefusal {
  id: string;
  code: string;
  details: Record<string, unknown>[];
}

export interface StayBulkDeleteResult {
  deleted: { id: string; code: string }[];
  refused: StayBulkRefusal[];
}

/** The most rows one command takes (`STAY_BULK_MAX_ITEMS` of the server): the screen splits a larger selection. */
export const STAY_BULK_MAX_ITEMS = 100;

/** The most rows a page of the list holds: "Chọn cả N bản ghi khớp bộ lọc" reads the matching rows this many at a time. */
export const STAY_LIST_MAX_PAGE_SIZE = 100;

/**
 * The most rows one selection of "all the rows that match" takes. The bulk commands are throttled (20 requests a minute,
 * 100 rows each), so a selection of this size is the most one minute of commands can do without being refused halfway;
 * a larger one is not offered and the screen says to narrow the filters.
 */
export const STAY_SELECT_ALL_MAX = 1000;

/** The most rows "Xuất Excel các dòng đã chọn" takes (`STAY_EXPORT_MAX_IDS` of the server): the ids travel in the address. */
export const STAY_EXPORT_MAX_IDS = 200;

export const stayBulkApi = {
  deleteMany: (items: StayBulkItem[]) =>
    api.post<StayBulkDeleteResult>('/stay-register/bulk/delete', { items }).then((response) => response.data),
};
