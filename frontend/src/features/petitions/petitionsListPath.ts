/**
 * The way back to the petition list with the filters and the page it had when a petition was opened from it. Kept for the
 * tab; the auth store drops it on sign-out.
 */
export const PETITIONS_LIST_SEARCH_KEY = 'petitions:list-search';
const LIST = '/petitions';

export function rememberPetitionsList(search: string): void {
  try {
    sessionStorage.setItem(PETITIONS_LIST_SEARCH_KEY, search);
  } catch {
    // Storage blocked: going back shows the plain list.
  }
}

export function petitionsListPath(): string {
  try {
    const search = sessionStorage.getItem(PETITIONS_LIST_SEARCH_KEY) ?? '';
    return search.startsWith('?') ? `${LIST}${search}` : LIST;
  } catch {
    return LIST;
  }
}
