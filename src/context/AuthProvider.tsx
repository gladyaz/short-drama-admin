import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ApiError,
  fetchWhoami,
  login as loginRequest,
  logout as logoutRequest,
  refreshTokens,
  setAccessTokenProvider,
  setUnauthorizedHandler,
} from '../lib/api';
import type { AuthUserDto } from '../lib/api';
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
} from '../lib/auth/token-store';
import {
  AuthContext,
  type AuthContextValue,
  type AuthStatus,
} from './AuthContext';

const ADMIN_ROLE = 'admin';
const HTTP_FORBIDDEN = 403;

/**
 * Resolves whether the currently-authenticated caller has the admin role, via
 * `GET /admin/whoami`. A 403 (`AdminGuard` rejecting a non-admin token) is a
 * normal, expected outcome here — not an error — so it resolves `false`
 * rather than throwing. Any other failure (network error, unexpected 401,
 * 5xx) is rethrown so the caller can decide how to handle it.
 */
async function resolveIsAdmin(): Promise<boolean> {
  try {
    const status = await fetchWhoami();
    return status.role === ADMIN_ROLE;
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_FORBIDDEN) {
      return false;
    }
    throw error;
  }
}

/**
 * Auth session provider (11C-A2).
 *
 * Token strategy: access token in memory only (wired into the API client via
 * `setAccessTokenProvider`); refresh token in `sessionStorage` only. Tokens
 * are never logged anywhere in this module.
 *
 * On mount, if a refresh token is already present in `sessionStorage` (a
 * returning session), a silent refresh restores the access token and
 * re-verifies the admin role before `status` becomes `ready` — this is what
 * lets `RequireAdmin` avoid flashing the login page for a returning admin.
 *
 * Refresh-on-401: registers an `unauthorizedHandler` with the API client so
 * any authenticated request that gets a 401 triggers a single, de-duplicated
 * refresh attempt (concurrent 401s share one in-flight refresh) before the
 * client retries the original request once. A failed refresh always clears
 * all tokens and drops the session.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const refreshInFlightRef = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    setAccessTokenProvider(getAccessToken);
    return () => setAccessTokenProvider(null);
  }, []);

  const dropSession = useCallback(() => {
    clearTokens();
    setUser(null);
    setIsAdmin(false);
  }, []);

  /**
   * Performs the actual `POST /auth/refresh` call, storing the rotated
   * tokens on success. De-duplicated via `refreshInFlightRef` so concurrent
   * 401s (or a 401 racing the mount-time silent refresh) never issue more
   * than one refresh request at a time.
   */
  const performRefresh = useCallback((): Promise<boolean> => {
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const attempt = (async () => {
      const currentRefreshToken = getRefreshToken();
      if (!currentRefreshToken) {
        return false;
      }
      try {
        const response = await refreshTokens(currentRefreshToken);
        setAccessToken(response.accessToken);
        setRefreshToken(response.refreshToken);
        setUser(response.user);
        return true;
      } catch {
        // Invalid/expired refresh token, or the refresh request itself
        // failed — never leave a half-valid session lying around.
        dropSession();
        return false;
      }
    })();

    refreshInFlightRef.current = attempt;
    return attempt.finally(() => {
      refreshInFlightRef.current = null;
    });
  }, [dropSession]);

  useEffect(() => {
    setUnauthorizedHandler(performRefresh);
    return () => setUnauthorizedHandler(null);
  }, [performRefresh]);

  useEffect(() => {
    let cancelled = false;

    async function initialize(): Promise<void> {
      const existingRefreshToken = getRefreshToken();
      if (!existingRefreshToken) {
        if (!cancelled) setStatus('ready');
        return;
      }

      const refreshed = await performRefresh();
      if (cancelled) return;

      if (refreshed) {
        try {
          const admin = await resolveIsAdmin();
          if (!cancelled) setIsAdmin(admin);
        } catch {
          if (!cancelled) dropSession();
        }
      }

      if (!cancelled) setStatus('ready');
    }

    void initialize();
    return () => {
      cancelled = true;
    };
    // Runs once on mount. `performRefresh`/`dropSession` are stable
    // (useCallback with stable deps), so this intentionally does not re-run
    // on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const response = await loginRequest(email, password);
      setAccessToken(response.accessToken);
      setRefreshToken(response.refreshToken);
      setUser(response.user);

      try {
        const admin = await resolveIsAdmin();
        setIsAdmin(admin);
      } catch (error) {
        // Whoami failing right after a freshly-issued token is unexpected;
        // don't leave a half-established session around — fail the login.
        dropSession();
        throw error;
      }
    },
    [dropSession],
  );

  const logout = useCallback(async () => {
    const currentRefreshToken = getRefreshToken();
    try {
      if (currentRefreshToken) {
        await logoutRequest(currentRefreshToken);
      }
    } catch {
      // Best-effort: the local session is cleared below regardless of
      // whether the backend call succeeded.
    } finally {
      dropSession();
    }
  }, [dropSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      isAuthenticated: user !== null,
      isAdmin,
      login,
      logout,
    }),
    [status, user, isAdmin, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
