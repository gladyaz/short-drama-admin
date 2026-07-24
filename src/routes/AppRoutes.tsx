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
 * `/series` (11C-A4) and `/media` (11C-A5) both render real content: series
 * grouped client-side and the flat episode list, respectively, from the
 * real, published-only `GET /videos/feed` (there is no series entity or
 * admin media-list endpoint on the backend — see `DECISIONS.md`). Each page
 * also includes badged, contract-only surfaces (create/edit forms, the
 * upload form) for backend endpoints that do not exist yet or are
 * intentionally not wired until a later work unit.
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
