import { useEffect, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { SIDEBAR_PERSISTENT_QUERY } from './breakpoints';
import { NAV_ITEMS } from './nav-items';

export const SIDEBAR_ID = 'admin-sidebar';

/** Matches every element type that can receive keyboard focus, for the
 * drawer's focus trap. Deliberately dependency-free (no `focus-trap` /
 * `focus-trap-react` package in this repo). */
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

interface SidebarProps {
  /** Whether the mobile drawer is open. Ignored at `md`+, where the sidebar
   * is always persistent regardless of this flag. */
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Primary navigation (11C-A3, hardened 11C-R1). A single component serves
 * both layouts: persistent from `md` (`md:static md:translate-x-0`), and an
 * off-canvas drawer below it, slid in/out via `isOpen` (a translate-x
 * transform, so no mount/unmount jank). The semi-opaque backdrop is only
 * rendered while the drawer is open, and closes it on click; navigating via a
 * link also closes it so the drawer doesn't linger open after a route
 * change.
 *
 * `isDialogMode` (`isOpen` AND below `md`, via `useMediaQuery`) gates the
 * drawer's dialog a11y: `role="dialog"` + `aria-modal`, initial focus moving
 * into the drawer, a Tab focus trap, and `Esc`-to-close all apply ONLY in
 * that state. At `md`+ the sidebar is a persistent landmark, not a dialog, so
 * none of this applies even if `isOpen` happens to be `true`.
 */
export function Sidebar({ isOpen, onClose }: SidebarProps) {
  const isPersistent = useMediaQuery(SIDEBAR_PERSISTENT_QUERY);
  const isDialogMode = isOpen && !isPersistent;
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isDialogMode) {
      return;
    }

    const container = navRef.current;
    if (!container) {
      return;
    }

    const getFocusable = (): HTMLElement[] =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

    // Move focus into the drawer as soon as it opens, so keyboard/screen
    // reader users land inside it rather than on whatever was focused
    // behind it (the now-hidden hamburger toggle).
    const [firstFocusable] = getFocusable();
    firstFocusable?.focus();

    // An arrow function (not a nested `function` declaration) so TypeScript
    // preserves the `container` non-null narrowing from the guard above
    // inside this closure.
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        return;
      }

      const isFocusInside = container.contains(document.activeElement);

      if (event.shiftKey) {
        if (!isFocusInside || document.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!isFocusInside || document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isDialogMode, onClose]);

  return (
    <>
      {isDialogMode ? (
        <div
          data-testid="sidebar-backdrop"
          onClick={onClose}
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
        />
      ) : null}

      <nav
        id={SIDEBAR_ID}
        ref={navRef}
        aria-label="Primary"
        role={isDialogMode ? 'dialog' : undefined}
        aria-modal={isDialogMode ? true : undefined}
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-border bg-surface pt-safe pb-safe pl-safe transition-transform duration-200 ease-in-out md:static md:z-auto md:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-4 py-6">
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
                    `flex min-h-11 items-center rounded-md px-3 py-2 text-sm font-medium transition-colors ${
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
        </div>
      </nav>
    </>
  );
}
