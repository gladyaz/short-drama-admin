import { Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import DashboardPage from '../pages/DashboardPage';
import LoginPage from '../pages/LoginPage';
import MediaPage from '../pages/MediaPage';
import SeriesPage from '../pages/SeriesPage';
import { RequireAdmin } from './RequireAdmin';

/**
 * The route tree (11C-A3):
 *   - `/login`          — public (real login since A2)
 *   - `/`, `/series`, `/media` — protected behind `RequireAdmin`, and nested
 *     under `AppShell` (sidebar + header), which renders them via `Outlet`.
 *
 * `/series` and `/media` render labeled placeholder pages for now; the real
 * Series/Episode feature content is added in A4/A5.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAdmin />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/series" element={<SeriesPage />} />
          <Route path="/media" element={<MediaPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
