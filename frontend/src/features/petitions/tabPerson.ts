import { authStore, layChuToken } from '@/stores/auth.store';

/** Who is signed in on this tab, for the keys of what is kept for one person alone; '' when nobody can be told. */
export function tabPerson(): string {
  const token = authStore.getAccessToken();
  return (token && layChuToken(token)) || authStore.getProfile()?.id || '';
}
