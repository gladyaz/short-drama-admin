/**
 * Central token storage for the admin dashboard's auth session (11C-A2).
 *
 * Token strategy (fixed by the Slice #2 approval — do not deviate):
 * - **Access token: in memory only.** A module-level variable, never written
 *   to any Web Storage and never logged. It is lost on reload by design; the
 *   session is restored via a silent refresh (see `AuthProvider`).
 * - **Refresh token: `sessionStorage` only** (never `localStorage`). It is
 *   cleared automatically when the browser tab closes, and explicitly on
 *   logout / failed refresh via {@link clearTokens}.
 *
 * This module has no React dependency so it can be shared by both the plain
 * API client layer (`setAccessTokenProvider`, `setUnauthorizedHandler`) and
 * the `AuthProvider`.
 */

const REFRESH_TOKEN_STORAGE_KEY = 'short-drama-admin.refreshToken';

let accessToken: string | null = null;

/** Returns the current in-memory access token, or `null` if not signed in. */
export function getAccessToken(): string | null {
  return accessToken;
}

/** Sets (or clears, with `null`) the in-memory access token. Never persisted. */
export function setAccessToken(token: string | null): void {
  accessToken = token;
}

/** Returns the refresh token persisted in `sessionStorage`, or `null`. */
export function getRefreshToken(): string | null {
  return sessionStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
}

/** Sets (or clears, with `null`) the `sessionStorage`-persisted refresh token. */
export function setRefreshToken(token: string | null): void {
  if (token) {
    sessionStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, token);
  } else {
    sessionStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  }
}

/**
 * Clears both the in-memory access token and the `sessionStorage` refresh
 * token. Used on logout and whenever a refresh attempt fails (invalid/expired
 * refresh token), so the client never holds a stale, unusable session.
 */
export function clearTokens(): void {
  setAccessToken(null);
  setRefreshToken(null);
}
