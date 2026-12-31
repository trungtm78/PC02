import { tabPerson } from './tabPerson';

/** One intended save: the text and the key it was sent under, so that a retry of the same text is the same save. */
export interface ResultAttempt {
  content: string;
  requestKey: string;
}

export interface ResultDraft {
  text: string;
  attempt: ResultAttempt | null;
}

/**
 * Dropped when the person signs out themselves (`forgetResultDrafts`), kept when the session merely expires. Not among
 * the keys `authStore.clearTokens` drops: that also runs when a dead session is found, which is when a draft is needed.
 */
export const RESULT_DRAFT_PREFIX = 'petition-result-draft:';

/** Per person as well as per petition: another person signing in on this tab never meets the text. */
function draftKey(petitionId: string): string {
  return `${RESULT_DRAFT_PREFIX}${tabPerson()}:${petitionId}`;
}

export function readResultDraft(petitionId: string): ResultDraft | null {
  try {
    const raw = sessionStorage.getItem(draftKey(petitionId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ResultDraft> | null;
    if (!parsed || typeof parsed.text !== 'string' || parsed.text.trim() === '') return null;
    const { attempt } = parsed;
    const usable = typeof attempt?.content === 'string' && typeof attempt.requestKey === 'string';
    return { text: parsed.text, attempt: usable ? attempt : null };
  } catch {
    // Storage blocked or unreadable: there is no draft to offer.
    return null;
  }
}

/** Whether something typed for this petition was never saved, for the mark on its row. */
export const hasResultDraft = (petitionId: string): boolean => readResultDraft(petitionId) !== null;

/** Blank text is no draft: it removes the one there is. */
export function writeResultDraft(petitionId: string, draft: ResultDraft): void {
  try {
    if (draft.text.trim() === '') sessionStorage.removeItem(draftKey(petitionId));
    else sessionStorage.setItem(draftKey(petitionId), JSON.stringify(draft));
  } catch {
    // Storage blocked: the text still lives in the open popup.
  }
}

/** The person signed out: nothing they typed stays on this tab. */
export function forgetResultDrafts(): void {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(RESULT_DRAFT_PREFIX)) sessionStorage.removeItem(key);
  } catch {
    // Storage blocked: no draft was ever written.
  }
}

export const clearResultDraft = (petitionId: string): void => writeResultDraft(petitionId, { text: '', attempt: null });
