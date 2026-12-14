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

export const stayBulkApi = {
  deleteMany: (items: StayBulkItem[]) =>
    api.post<StayBulkDeleteResult>('/stay-register/bulk/delete', { items }).then((response) => response.data),
};
