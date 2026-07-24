import { useAuth } from '../context/AuthContext';

/**
 * Protected home route. Renders behind `RequireAdmin`, so reaching this
 * component already proves an authenticated admin session. 11C-A3 replaces
 * this with the real dashboard shell (responsive sidebar/header, Red Panda
 * dark); for now it establishes the routing/theme/API-client/auth
 * foundation plus a minimal logout control.
 */
export default function DashboardPage() {
  const { user, logout } = useAuth();

  return (
    <main className="min-h-screen bg-background px-6 py-10 text-text">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <div className="flex items-center gap-3 text-sm">
          {user ? (
            <span className="text-text-secondary">{user.email}</span>
          ) : null}
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-md border border-border px-3 py-1.5 font-medium text-text transition-colors hover:bg-surface"
          >
            Log out
          </button>
        </div>
      </div>
      <p className="mt-2 text-sm text-text-secondary">
        Admin dashboard shell arrives in 11C-A3. This scaffold establishes
        routing, theme, the API client, and admin authentication.
      </p>
    </main>
  );
}
