/**
 * Codex challenge #5: api.ts request interceptor must NOT overwrite a
 * per-request Authorization header. Otherwise pending-token calls
 * (firstLoginChangePassword, sendEmailOtp, verifyTwoFa) get their bearer
 * silently replaced by a stale accessToken from sessionStorage, causing
 * the backend guard to reject with 401.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { InternalAxiosRequestConfig } from 'axios';
import { api } from '../api';
import { sessionHasEnded, takeReturnPath } from '../returnPath';

type RequestHandler = (config: InternalAxiosRequestConfig) => InternalAxiosRequestConfig;

/** Runs the request interceptor (the first request handler) over a request carrying `headers`. */
function intercept(headers: Record<string, string> = {}) {
  const { handlers } = api.interceptors.request as unknown as { handlers: { fulfilled: RequestHandler }[] };
  return handlers[0].fulfilled({ headers } as unknown as InternalAxiosRequestConfig);
}

describe('api request interceptor — Authorization header', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('attaches accessToken from sessionStorage when no header is set', () => {
    sessionStorage.setItem('accessToken', 'session_token_xyz');
    const result = intercept();
    expect(result.headers.Authorization).toBe('Bearer session_token_xyz');
  });

  // Codex #5: per-request token (e.g. changePasswordToken) must survive.
  it('preserves an existing Authorization header even when sessionStorage has a token', () => {
    sessionStorage.setItem('accessToken', 'session_token_xyz');
    const result = intercept({ Authorization: 'Bearer per_request_pending_token' });
    expect(result.headers.Authorization).toBe('Bearer per_request_pending_token');
  });

  it('does not set Authorization when neither sessionStorage nor per-request header exists', () => {
    const result = intercept();
    expect(result.headers.Authorization).toBeUndefined();
  });
});

describe('api response interceptor — a session that ended (AC-107)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    takeReturnPath();
  });

  it('a 401 that cannot be refreshed notes that the session ended, for the sign-in screen to say so', async () => {
    sessionStorage.setItem('accessToken', 'expired');
    await expect(
      api.get('/stay-register/entries', {
        adapter: (config) =>
          Promise.reject(Object.assign(new Error('401'), { config, response: { status: 401 } })),
      }),
    ).rejects.toThrow('401');
    expect(sessionStorage.getItem('accessToken')).toBeNull();
    expect(sessionHasEnded()).toBe(true);
  });
});
