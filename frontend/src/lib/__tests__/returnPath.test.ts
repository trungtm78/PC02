import { describe, it, expect, beforeEach } from 'vitest';
import {
  afterSignInPath,
  forgetReturnPath,
  noteSessionEnded,
  rememberReturnPath,
  returnablePath,
  sessionHasEnded,
  takeReturnPath,
} from '../returnPath';

describe('returnPath (AC-107: after the session ended, sign-in comes back to the page)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    takeReturnPath(); // lifts a sign-out of an earlier case
  });

  it('remembers the page and gives it back once', () => {
    rememberReturnPath('/so-tam-dinh-chi/e1/edit?tab=history#top');
    expect(takeReturnPath()).toBe('/so-tam-dinh-chi/e1/edit?tab=history#top');
    expect(takeReturnPath()).toBeNull();
  });

  it('the home page when nothing was remembered', () => {
    expect(afterSignInPath()).toBe('/dashboard');
  });

  it('the remembered page, then the home page again', () => {
    rememberReturnPath('/so-tam-dinh-chi/e1');
    expect(afterSignInPath()).toBe('/so-tam-dinh-chi/e1');
    expect(afterSignInPath()).toBe('/dashboard');
  });

  it.each(['/login', '/login?x=1', '/auth/2fa', '/auth/first-login-change-password', '/forgot-password'])(
    'does not remember a screen of the sign-in itself (%s): it would loop',
    (path) => {
      rememberReturnPath(path);
      expect(takeReturnPath()).toBeNull();
    },
  );

  it.each(['//evil.example/x', '/\\evil.example', 'https://evil.example/x', 'javascript:alert(1)', '', 'so-tam-dinh-chi'])(
    'does not follow a path that leaves the app (%s)',
    (path) => {
      expect(returnablePath(path)).toBeNull();
      rememberReturnPath(path);
      expect(takeReturnPath()).toBeNull();
    },
  );

  it('does not follow what another script put in the storage', () => {
    sessionStorage.setItem('pc02:return-to', '//evil.example/x');
    expect(takeReturnPath()).toBeNull();
  });

  it('remembers nothing after a sign-out until somebody signs in: the next person does not come back to the page', () => {
    rememberReturnPath('/so-tam-dinh-chi/e1');
    forgetReturnPath();
    expect(takeReturnPath()).toBeNull();
    forgetReturnPath();
    rememberReturnPath('/so-tam-dinh-chi/e2');
    expect(takeReturnPath()).toBeNull();
    // The sign-in lifted it: the page remembered afterwards is kept.
    rememberReturnPath('/so-tam-dinh-chi/e3');
    expect(takeReturnPath()).toBe('/so-tam-dinh-chi/e3');
  });

  it('a session that ended is noted with the page, until somebody signs in', () => {
    window.history.pushState({}, '', '/so-tam-dinh-chi/e1');
    sessionStorage.setItem('accessToken', 'old');
    noteSessionEnded();
    window.history.pushState({}, '', '/');
    expect(sessionHasEnded()).toBe(true);
    // Reading it does not use it up: the sign-in screen may be drawn or loaded again.
    expect(sessionHasEnded()).toBe(true);
    expect(takeReturnPath()).toBe('/so-tam-dinh-chi/e1');
    expect(sessionHasEnded()).toBe(false);
  });

  it('nothing ended when there was no session', () => {
    localStorage.clear();
    noteSessionEnded();
    expect(sessionHasEnded()).toBe(false);
  });

  it('a refresh token alone is a session that can end', () => {
    localStorage.setItem('refreshToken', 'r');
    noteSessionEnded();
    expect(sessionHasEnded()).toBe(true);
    localStorage.clear();
  });

  it('a sign-out is not an ended session, not even by an answer that arrives after it', () => {
    sessionStorage.setItem('accessToken', 'old');
    noteSessionEnded();
    forgetReturnPath();
    expect(sessionHasEnded()).toBe(false);
    noteSessionEnded();
    expect(sessionHasEnded()).toBe(false);
  });

  it('with no path given, the page of the browser is the one remembered', () => {
    window.history.pushState({}, '', '/so-tam-dinh-chi/e9/edit');
    rememberReturnPath();
    expect(takeReturnPath()).toBe('/so-tam-dinh-chi/e9/edit');
    window.history.pushState({}, '', '/');
  });
});
