import { useAuth } from '../context/AuthContext';

/**
 * Shown by `RequireAdmin` for an authenticated user whose account does not
 * have the admin role (`GET /admin/whoami` returned 403). This is a UI
 * convenience only — the real enforcement boundary is the backend's
 * `AdminGuard`, which already rejected every admin-only request for this
 * session.
 */
export default function NotAuthorizedPage() {
  const { user, logout } = useAuth();

  return (
    <main
      role="alert"
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6 text-center"
    >
      <h1 className="text-2xl font-bold text-error">Admin access required</h1>
      <p className="max-w-md text-sm text-text-secondary">
        {user ? `The account ${user.email} is` : 'Your account is'} signed in
        but does not have admin access to this dashboard. Contact an
        administrator if you believe this is a mistake.
      </p>
      <button
        type="button"
        onClick={() => void logout()}
        className="rounded-md border border-border px-4 py-2 text-sm font-medium text-text transition-colors hover:bg-surface"
      >
        Sign out
      </button>
    </main>
  );
}
