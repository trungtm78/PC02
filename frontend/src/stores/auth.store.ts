/**
 * Auth store using localStorage for refresh token persistence
 * and sessionStorage for access token (tab-scoped security).
 *
 * Profile (id, teams, primaryTeam) is fetched via GET /auth/me after
 * setTokens and cached in sessionStorage. JWT only carries email/role/canDispatch.
 */

import { TEN_SU_KIEN_DOI_TOKEN } from './auth-su-kien';

const PROFILE_KEY = 'authProfile';
/** Prefixes of the tab-scoped keys screens keep per person; cleared on sign-out (`clearTokens`). */
const PER_PERSON_SESSION_PREFIXES = ['stay-register:list-search:', 'petitions:list-search:'];
/** Sự kiện token đổi (đăng nhập, đăng xuất, làm mới). Xuất ra để nơi khác cùng nghe. */
export const TOKEN_EVENT = TEN_SU_KIEN_DOI_TOKEN;

export interface AuthTeam {
  teamId: string;
  teamName: string;
  isLeader: boolean;
}

// v0.35a: ward officer identity from /auth/me
export interface AuthWardTeam {
  id: string;
  name: string;
  code: string;
  ward: {
    id: string;
    name: string;
    officialCode: string | null;
    code: string;
  } | null;
}

export interface AuthUser {
  id: string;
  email: string;
  username?: string;
  firstName?: string | null;
  lastName?: string | null;
  role: string;
  canDispatch?: boolean;
  teams: AuthTeam[];
  primaryTeam: { teamId: string; teamName: string } | null;
  // v0.35a additive: missing fields → undefined, components use optional chaining
  isWardOfficer?: boolean;
  wardTeam?: AuthWardTeam | null;
  /** Quyền THẬT của vai trò, dạng 'action:subject' (khớp PermissionsGuard). Thiếu = hồ sơ cũ chưa có trường này. */
  permissions?: string[];
}

/** Minimal subset decoded from JWT — used as fallback when profile not yet hydrated. */
export interface JwtAuthUser {
  email: string;
  role: string;
  canDispatch?: boolean;
  // Additive (luôn undefined từ JWT) — để union AuthUser|JwtAuthUser truy cập optional chaining đồng nhất.
  isWardOfficer?: boolean;
  wardTeam?: AuthWardTeam | null;
}

function parseJwtPayload(token: string): JwtAuthUser | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return {
      email: payload.email as string,
      role: payload.role as string,
      canDispatch: payload.canDispatch === true,
    };
  } catch {
    return null;
  }
}

/** `sub` (id người dùng) của JWT; `null` nếu không đọc được. */
export function layChuToken(token: string): string | null {
  try {
    const phan = token.split('.');
    if (phan.length !== 3) return null;
    const noiDung = JSON.parse(atob(phan[1].replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown };
    return typeof noiDung.sub === 'string' ? noiDung.sub : null;
  } catch {
    return null;
  }
}

function dispatchTokenChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(TOKEN_EVENT));
  }
}

export const authStore = {
  setTokens(accessToken: string, refreshToken: string) {
    // Hồ sơ đệm là của NGƯỜI KHÁC (đăng nhập tài khoản khác trong cùng tab) → bỏ, để useAuthHydration nạp lại đúng
    // người. Trước 19/09/2026 hồ sơ cũ (tổ, vai trò, quyền của người trước) sống tới khi đóng tab. Làm mới token của
    // cùng người thì giữ. Token không đọc được → bỏ (an toàn hơn giữ nhầm người).
    const hoSo = this.getProfile();
    if (hoSo && layChuToken(accessToken) !== hoSo.id) sessionStorage.removeItem(PROFILE_KEY);
    sessionStorage.setItem('accessToken', accessToken);
    localStorage.setItem('refreshToken', refreshToken);
    dispatchTokenChanged();
  },

  /**
   * Chỉ ghi token truy cập của TAB NÀY (nhận từ tab khác qua `chiaSePhien`). Không đụng refresh token: nó vốn dùng
   * chung ở `localStorage`, và tab nhận phiên không được phép "đăng nhập lại" thay người dùng.
   */
  setAccessToken(accessToken: string) {
    sessionStorage.setItem('accessToken', accessToken);
    dispatchTokenChanged();
  },

  clearTokens() {
    sessionStorage.removeItem('accessToken');
    sessionStorage.removeItem(PROFILE_KEY);
    // What screens keep for the person in this tab (where a list was) goes with the session: the next person to sign in
    // on this tab does not come back to it.
    for (const key of Object.keys(sessionStorage)) {
      if (PER_PERSON_SESSION_PREFIXES.some((prefix) => key.startsWith(prefix))) sessionStorage.removeItem(key);
    }
    localStorage.removeItem('refreshToken');
    dispatchTokenChanged();
  },

  getAccessToken(): string | null {
    return sessionStorage.getItem('accessToken');
  },

  getRefreshToken(): string | null {
    return localStorage.getItem('refreshToken');
  },

  setProfile(profile: AuthUser) {
    sessionStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    dispatchTokenChanged();
  },

  getProfile(): AuthUser | null {
    const raw = sessionStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AuthUser;
    } catch {
      return null;
    }
  },

  /**
   * Returns the cached AuthUser profile if available; otherwise falls back to
   * a minimal subset decoded from the JWT (id-less). Forms that rely on
   * `id`/`teams`/`primaryTeam` MUST gate on `getProfile()` (not getUser()).
   */
  getUser(): AuthUser | JwtAuthUser | null {
    const profile = this.getProfile();
    if (profile) return profile;
    const token = this.getAccessToken();
    if (!token) return null;
    return parseJwtPayload(token);
  },

  isAuthenticated(): boolean {
    return !!this.getAccessToken();
  },

  /** Subscribe to token/profile changes. Returns an unsubscribe function. */
  onTokenChanged(handler: () => void): () => void {
    if (typeof window === 'undefined') return () => {};
    window.addEventListener(TOKEN_EVENT, handler);
    return () => window.removeEventListener(TOKEN_EVENT, handler);
  },
};

export const AUTH_TOKEN_EVENT = TOKEN_EVENT;
