import { api } from '@/lib/api';
import { extractApiError } from '@/lib/api-errors';
import { petitionResults as L } from '@/locales/petitionResults.vi';

export const RESULT_MAX_LENGTH = 5000;
export const RESULT_PAGE_SIZE = 20;

/** The codes the server refuses a result with; the words are in the locale file. */
export const RESULT_ERROR = {
  FORBIDDEN: 'PETITION_RESULT_FORBIDDEN',
  TOO_LONG: 'PETITION_RESULT_TOO_LONG',
  CANNOT_BE_CLEARED: 'PETITION_RESULT_CANNOT_BE_CLEARED',
} as const;

export const RESULT_SOURCE = {
  POPUP: 'POPUP',
  FORM: 'FORM',
  CREATE: 'CREATE',
  IMPORT: 'IMPORT',
  LEGACY: 'LEGACY',
} as const;
export type ResultSource = (typeof RESULT_SOURCE)[keyof typeof RESULT_SOURCE];

export interface ResultEntry {
  id: string;
  seq: number;
  content: string;
  /** `null` for a result that was there before results had a history. */
  reportedAt: string | null;
  source: ResultSource;
  enteredBy: { id: string; name: string } | null;
  enteredTeam: { id: string; name: string } | null;
}

export interface ResultPage {
  data: ResultEntry[];
  total: number;
  nextCursor: number | null;
}

/** What a saved result changed on the petition itself: enough to bring a row or a form up to date in place. */
export interface PetitionAfterResult {
  id: string;
  ketQuaXuLyKhac: string | null;
  ketQuaBaoCaoLuc: string | null;
  updatedAt: string;
  /** Who reported it, as the list names them: the unit, or the person when they had none. */
  reportedBy?: string | null;
}

export const petitionResultsApi = {
  /** Newest first. `cursor` is the `nextCursor` of the page before. */
  list: (petitionId: string, cursor?: number) =>
    api
      .get<ResultPage>(`/petitions/${petitionId}/results`, {
        params: { limit: RESULT_PAGE_SIZE, ...(cursor === undefined ? {} : { cursor }) },
      })
      .then((r) => r.data),
  /** `requestKey` names one intended save: sent again with the same key, the server answers the entry it already has. */
  add: (petitionId: string, body: { content: string; requestKey: string }) =>
    api
      .post<{ data: ResultEntry; petition: PetitionAfterResult }>(`/petitions/${petitionId}/results`, body)
      .then(({ data: { data, petition } }) => ({
        data,
        petition: { ...petition, reportedBy: data.enteredTeam?.name ?? data.enteredBy?.name ?? null },
      })),
};

/** The petition is not this person's to report on any more (or is gone): the buttons that offer it are out of date. */
export const isRefused = (err: unknown): boolean => [403, 404].includes(extractApiError(err).status ?? -1);

/** The request got no answer: whether the server saved the result is unknown. */
export const isUnanswered = (err: unknown): boolean => extractApiError(err).status === 0;

/** Why a result was not saved, in the person's words. */
export function resultErrorText(err: unknown): string {
  const { code, status } = extractApiError(err);
  if (code && L.errors[code]) return L.errors[code];
  // Refused before the results service was reached (the role lost the permission): the same thing to the person.
  if (status === 403) return L.errors[RESULT_ERROR.FORBIDDEN];
  if (isUnanswered(err)) return L.noAnswer;
  if (status === 401) return L.sessionEnded;
  return L.saveFailed;
}
