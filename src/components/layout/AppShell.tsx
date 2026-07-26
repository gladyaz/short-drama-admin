import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

/**
 * The authenticated app shell (11C-A3, hardened 11C-R1): a persistent left
 * sidebar from the `md` breakpoint (768px) that collapses into a toggleable
 * off-canvas drawer below it, plus a header bar. Feature pages (11C-A4/A5)
 * render via the nested `Outlet`.
 *
 * Rendered only inside `RequireAdmin` (see `AppRoutes`), so every page under
 * this shell is already known to belong to an authenticated admin session.
 *
 * `min-w-0` on the content column, plus `overflow-x-hidden` on both the
 * scroll container and the shell root, keep the page body from ever
 * scrolling horizontally regardless of what a feature page renders.
 *
 * `<main>` carries `pb-safe`/`pl-safe`/`pr-safe` (bottom/left/right insets —
 * the top inset is already handled by `Header`'s `pt-safe`) so page content
 * clears the home indicator and any side cutouts. Those `env(...)` utilities
 * are applied to `<main>` itself and NOT combined with the visual
 * `px-4 py-6 sm:px-6 lg:px-8` padding on the same element on purpose: both
 * sets of classes are same-specificity Tailwind utilities, and the safe-area
 * ones are defined later in the generated stylesheet, so co-locating them
 * would let a `0px` `env()` fallback (the common case, on any non-notched
 * device) silently win the cascade and zero out the real padding. Splitting
 * them across `<main>` (insets) and this inner `<div>` (visual padding) makes
 * the two stack additively instead, so desktop/normal-device spacing is
 * unchanged and notch/home-indicator clearance is still guaranteed.
 */
export function AppShell() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  return (
    <div className="flex min-h-screen overflow-x-hidden bg-background text-text">
      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={() => setIsSidebarOpen((open) => !open)}
        />
        <main className="min-w-0 flex-1 overflow-x-hidden pb-safe pl-safe pr-safe">
          <div className="px-4 py-6 sm:px-6 lg:px-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
