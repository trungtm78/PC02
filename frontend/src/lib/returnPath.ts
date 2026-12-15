/**
 * Where to go after signing in again (AC-107, BH-14): the page the person was on when the session ended, or the page a
 * new tab was opened at. Kept in `sessionStorage` (the tab's own, like the token) because the session-expiry redirect is a
 * full page load, and read once by whichever screen completes the sign-in.
 */
const KEY = 'pc02:return-to';
/** Present while the sign-in screen has to say that the session ended. */
const ENDED_KEY = 'pc02:session-ended';

/** The screens of the sign-in itself: coming back to one of them would loop. */
const SIGN_IN_PATHS = ['/login', '/auth', '/forgot-password'];

/** After an explicit sign-out nothing is remembered: the next person to sign in on this tab goes to the home page. */
let forgotten = false;

/** The path of this app that `path` names, or `null` for a path that is not one: another site, or a screen of the sign-in. */
export function returnablePath(path: string | null | undefined): string | null {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return null;
  let url: URL;
  try {
    url = new URL(path, window.location.origin);
  } catch {
    return null;
  }
  if (url.origin !== window.location.origin) return null;
  if (SIGN_IN_PATHS.some((p) => url.pathname === p || url.pathname.startsWith(`${p}/`))) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Remembers the page the person is on (or `path`) for the next sign-in. Nothing after an explicit sign-out. */
export function rememberReturnPath(path?: string): void {
  if (forgotten) return;
  const returnable = returnablePath(path ?? `${window.location.pathname}${window.location.search}${window.location.hash}`);
  if (returnable) sessionStorage.setItem(KEY, returnable);
}

/**
 * The session is over and the app is about to go to the sign-in: remembers the page, and that the sign-in screen has to
 * say why the person is there. Called BEFORE the tokens are dropped: with none, no session ended. Nothing after an
 * explicit sign-out.
 */
export function noteSessionEnded(): void {
  if (forgotten) return;
  rememberReturnPath();
  if (sessionStorage.getItem('accessToken') || localStorage.getItem('refreshToken')) sessionStorage.setItem(ENDED_KEY, '1');
}

/** Whether the person was sent to the sign-in because the session ended. Kept until somebody signs in or out. */
export function sessionHasEnded(): boolean {
  return sessionStorage.getItem(ENDED_KEY) !== null;
}

/** Sign-out: forget the page, and do not remember another until somebody signs in. */
export function forgetReturnPath(): void {
  forgotten = true;
  sessionStorage.removeItem(KEY);
  sessionStorage.removeItem(ENDED_KEY);
}

/** The page to go to after signing in, once: `null` when there is none (the caller goes to the home page). */
export function takeReturnPath(): string | null {
  forgotten = false;
  const saved = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  sessionStorage.removeItem(ENDED_KEY);
  return returnablePath(saved);
}

/** Where a sign-in that has just succeeded goes. */
export function afterSignInPath(): string {
  return takeReturnPath() ?? '/dashboard';
}
