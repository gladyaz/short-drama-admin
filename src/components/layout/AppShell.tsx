import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

/**
 * The authenticated app shell (11C-A3): a persistent left sidebar on desktop
 * that collapses into a toggleable off-canvas drawer on mobile, plus a
 * header bar. Feature pages (11C-A4/A5) render via the nested `Outlet`.
 *
 * Rendered only inside `RequireAdmin` (see `AppRoutes`), so every page under
 * this shell is already known to belong to an authenticated admin session.
 *
 * `min-w-0` on the content column, plus `overflow-x-hidden` on both the
 * scroll container and the shell root, keep the page body from ever
 * scrolling horizontally regardless of what a feature page renders.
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
        <main className="min-w-0 flex-1 overflow-x-hidden px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
