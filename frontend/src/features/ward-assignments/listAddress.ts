/**
 * The way back to the list with the card, the tags, the filters and the page it had (BH-32), as the petition form does.
 * Kept for the tab and for the person: the next one to sign in on the tab does not get somebody else's filters.
 */
import { authStore } from '@/stores/auth.store';
import { WARD_PATHS } from './menu';

const keyOfPerson = () => {
  const user = authStore.getUser();
  return `ward-assignments:list-search:${user ? ('id' in user ? user.id : user.email) : ''}`;
};

export function rememberWardList(search: string): void {
  try {
    sessionStorage.setItem(keyOfPerson(), search);
  } catch {
    // Storage blocked: going back shows the plain list.
  }
}

export function wardListPath(): string {
  try {
    const search = sessionStorage.getItem(keyOfPerson()) ?? '';
    return search.startsWith('?') ? `${WARD_PATHS.list}${search}` : WARD_PATHS.list;
  } catch {
    return WARD_PATHS.list;
  }
}
