import { useAuth } from '../../context/AuthContext';
import { SIDEBAR_ID } from './Sidebar';

interface HeaderProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
}

/**
 * Shell header (11C-A3): the mobile nav toggle (hidden on desktop, where the
 * sidebar is persistent), the signed-in admin's email, and a logout control
 * reusing `useAuth().logout` — no new API call is introduced here.
 */
export function Header({ isSidebarOpen, onToggleSidebar }: HeaderProps) {
  const { user, logout } = useAuth();

  return (
    <header className="flex items-center justify-between gap-4 border-b border-border bg-surface px-4 py-3 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          aria-label="Toggle navigation menu"
          aria-expanded={isSidebarOpen}
          aria-controls={SIDEBAR_ID}
          onClick={onToggleSidebar}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border text-text transition-colors hover:bg-surface-muted lg:hidden"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="h-5 w-5"
          >
            <line x1="4" y1="6" x2="20" y2="6" />
            <line x1="4" y1="12" x2="20" y2="12" />
            <line x1="4" y1="18" x2="20" y2="18" />
          </svg>
        </button>
        <span className="truncate text-sm font-semibold text-text lg:hidden">
          Short Drama Admin
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-3 text-sm">
        {user ? (
          <span className="hidden truncate text-text-secondary sm:inline">
            {user.email}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => void logout()}
          className="rounded-md border border-border px-3 py-1.5 font-medium text-text transition-colors hover:bg-surface-muted"
        >
          Log out
        </button>
      </div>
    </header>
  );
}
