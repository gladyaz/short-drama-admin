import { createContext, useContext } from 'react';
import type { AuthUserDto } from '../lib/api';

/**
 * `loading` while the initial session check (silent refresh + admin-role
 * verification) is in flight; `ready` once it has settled either way. Callers
 * (`RequireAdmin`) must not render the login page or the protected content
 * until `ready`, or a returning admin would see a login-page flash.
 */
export type AuthStatus = 'loading' | 'ready';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUserDto | null;
  /** Whether a session (tokens + fetched user) is currently established. */
  isAuthenticated: boolean;
  /** Whether the current session's `GET /admin/whoami` role is `"admin"`. */
  isAdmin: boolean;
  /**
   * The raw `GET /admin/whoami` role string for the current session (11C-R5).
   * `null` when unauthenticated, not-yet-resolved, or when `whoami` itself
   * was refused with 403 (`AdminGuard` rejects a non-admin caller before any
   * role is ever returned, so a non-admin caller's role is not observable
   * through this client today — see `src/lib/auth/capabilities.ts`).
   * `isAdmin` remains the authoritative admin check; `role` exists only to
   * feed the dormant `can(action, role)` capability policy.
   */
  role: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
