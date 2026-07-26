import { useAuth } from '../../context/AuthContext';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { Button, IconButton } from '../ui/Button';
import { SIDEBAR_PERSISTENT_QUERY } from './breakpoints';
import { SIDEBAR_ID } from './Sidebar';

interface HeaderProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
}

/**
 * Shell header (11C-A3, hardened 11C-R1): the mobile nav toggle (absent once
 * the sidebar is persistent, from `md`), the signed-in admin's email, and a
 * logout control reusing `useAuth().logout` — no new API call is introduced
 * here.
 *
 * `pt-safe`/`pr-safe` sit on the header itself (the top/right insets — the
 * left inset is the sidebar's job, and there is no bottom inset to clear
 * here), with the existing visual `px-4 py-3 sm:px-6 lg:px-8` padding moved
 * onto an inner `<div>` rather than combined on the same element — see the
 * comment in `AppShell.tsx` for why co-locating them would zero out the
 * padding on ordinary (non-notched) devices.
 *
 * The hamburger is gated on `useMediaQuery(SIDEBAR_PERSISTENT_QUERY)`
 * (JS, not just the `md:hidden` class it also carries) so it is genuinely
 * absent from the accessibility tree at `md`+ — jsdom applies no CSS, so a
 * class-only hide could never be asserted from a test, and this is the same
 * mechanism `Sidebar` uses to gate its own drawer-only dialog semantics.
 */
export function Header({ isSidebarOpen, onToggleSidebar }: HeaderProps) {
  const { user, logout } = useAuth();
  const isSidebarPersistent = useMediaQuery(SIDEBAR_PERSISTENT_QUERY);

  return (
    <header className="border-b border-border bg-surface pt-safe pr-safe">
      <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          {isSidebarPersistent ? null : (
            <IconButton
              aria-label="Toggle navigation menu"
              aria-expanded={isSidebarOpen}
              aria-controls={SIDEBAR_ID}
              onClick={onToggleSidebar}
              className="md:hidden"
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
            </IconButton>
          )}
          <span className="truncate text-sm font-semibold text-text md:hidden">
            Short Drama Admin
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-3 text-sm">
          {user ? (
            <span className="hidden truncate text-text-secondary sm:inline">
              {user.email}
            </span>
          ) : null}
          <Button variant="secondary" size="sm" onClick={() => void logout()}>
            Log out
          </Button>
        </div>
      </div>
    </header>
  );
}
