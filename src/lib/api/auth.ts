import { apiFetch } from './client';
import type { AdminRoleStatusDto, AuthResponseDto } from './types';

/**
 * `POST /auth/login`. `skipAuthRetry: true` — a failed login is a credentials
 * problem, not an expired-token problem, and there is no session yet to
 * refresh, so a 401 here must never trigger the refresh-on-401 mechanism.
 */
export function login(
  email: string,
  password: string,
): Promise<AuthResponseDto> {
  return apiFetch<AuthResponseDto>('/auth/login', {
    method: 'POST',
    json: { email, password },
    skipAuthRetry: true,
  });
}

/**
 * `POST /auth/refresh`. Tokens are ROTATED on every call — callers must
 * persist the newly returned `refreshToken`, not just the `accessToken`.
 * Always `skipAuthRetry: true`: this function IS the refresh mechanism, so a
 * 401 here (an invalid/expired refresh token) must never trigger another
 * refresh attempt (infinite-loop guard).
 */
export function refreshTokens(refreshToken: string): Promise<AuthResponseDto> {
  return apiFetch<AuthResponseDto>('/auth/refresh', {
    method: 'POST',
    json: { refreshToken },
    skipAuthRetry: true,
  });
}

/**
 * `POST /auth/logout`. Callers should treat this as best-effort: local
 * tokens are always cleared by the caller regardless of this call's outcome.
 */
export function logout(refreshToken: string): Promise<{ success: true }> {
  return apiFetch<{ success: true }>('/auth/logout', {
    method: 'POST',
    json: { refreshToken },
    skipAuthRetry: true,
  });
}

/**
 * `GET /admin/whoami`. Bearer-authenticated via the access token attached by
 * `apiFetch`. The server-side `AdminGuard` returns 403 for an authenticated
 * non-admin caller — that is the real enforcement boundary; the UI gate
 * (`RequireAdmin`) is convenience only.
 */
export function fetchWhoami(): Promise<AdminRoleStatusDto> {
  return apiFetch<AdminRoleStatusDto>('/admin/whoami');
}
