import { NavLink } from 'react-router-dom';
import { NAV_ITEMS } from './nav-items';

export const SIDEBAR_ID = 'admin-sidebar';

interface SidebarProps {
  /** Whether the mobile drawer is open. Ignored on desktop, where the
   * sidebar is always persistent regardless of this flag. */
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Primary navigation (11C-A3). A single component serves both layouts:
 * persistent on desktop (`lg:static lg:translate-x-0`), and an off-canvas
 * drawer on mobile, slid in/out via `isOpen` (a translate-x transform, so no
 * mount/unmount jank). The semi-opaque backdrop is only rendered while the
 * mobile drawer is open, and closes it on click; navigating via a link also
 * closes it so the drawer doesn't linger open after a route change.
 */
export function Sidebar({ isOpen, onClose }: SidebarProps) {
  return (
    <>
      {isOpen ? (
        <div
          data-testid="sidebar-backdrop"
          onClick={onClose}
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
        />
      ) : null}

      <nav
        id={SIDEBAR_ID}
        aria-label="Primary"
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col gap-1 overflow-y-auto border-r border-border bg-surface px-4 py-6 transition-transform duration-200 ease-in-out lg:static lg:z-auto lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-6 px-2 text-lg font-bold text-text">
          Short Drama Admin
        </div>
        <ul className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                onClick={onClose}
                className={({ isActive }) =>
                  `block rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-primary/15 text-primary'
                      : 'text-text-secondary hover:bg-surface-muted hover:text-text'
                  }`
                }
              >
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
