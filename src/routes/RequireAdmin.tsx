import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Spinner } from '../components/Spinner';
import { useAuth } from '../context/AuthContext';
import NotAuthorizedPage from '../pages/NotAuthorizedPage';

/**
 * Protected-route wrapper for admin-only routes (11C-A2).
 *
 * - `status === 'loading'` (a silent refresh may be in flight): render a
 *   spinner rather than the login page or the protected content, so a
 *   returning admin never sees a login-page flash.
 * - Unauthenticated (no valid session): redirect to `/login`, preserving the
 *   original location so `LoginPage` can send the admin back afterward.
 * - Authenticated but not admin (`GET /admin/whoami` returned 403): render
 *   the not-authorized screen, never the protected outlet.
 * - Authenticated admin: render the protected outlet.
 *
 * The server-side `AdminGuard` remains the real enforcement boundary — this
 * UI gate is convenience only.
 */
export function RequireAdmin() {
  const { status, isAuthenticated, isAdmin } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <Spinner label="Checking your session" />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!isAdmin) {
    return <NotAuthorizedPage />;
  }

  return <Outlet />;
}
