/**
 * The way back to the petition list with the filters and the page it had when a petition was opened from it. Kept for the
 * tab and for the person: an expired session drops the tokens without a sign-out, and the next person to sign in must not
 * get these filters. The auth store drops every key of this prefix on sign-out.
 */
import { tabPerson } from './tabPerson';

const listSearchKey = () => `petitions:list-search:${tabPerson()}`;
const LIST = '/petitions';

export function rememberPetitionsList(search: string): void {
  try {
    sessionStorage.setItem(listSearchKey(), search);
  } catch {
    // Storage blocked: going back shows the plain list.
  }
}

export function petitionsListPath(): string {
  try {
    const search = sessionStorage.getItem(listSearchKey()) ?? '';
    return search.startsWith('?') ? `${LIST}${search}` : LIST;
  } catch {
    return LIST;
  }
}
