import { hoTen } from '@/lib/hoTen';

/** The person signed in, as the header names them: full name, else user name, else e-mail (unit accounts have none). */
export function displayName(
  user:
    | { firstName?: string | null; lastName?: string | null; username?: string | null; email?: string | null }
    | null
    | undefined,
): string {
  if (!user) return '—';
  return hoTen(user) || user.username || user.email || '—';
}
