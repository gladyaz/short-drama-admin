import { Outlet } from 'react-router-dom';

/**
 * Protected-route wrapper for admin-only routes.
 *
 * A2: real auth gate lands here. It will read the in-memory access token,
 * verify the admin role via `GET /admin/whoami`, redirect unauthenticated or
 * non-admin users to `/login`, and show a loading state while verifying. The
 * server-side `AdminGuard` remains the real enforcement boundary — this UI
 * gate is convenience only.
 *
 * For 11C-A1 (foundation only) this is a pass-through stub that always renders
 * the protected outlet.
 */
export function RequireAdmin() {
  return <Outlet />;
}
