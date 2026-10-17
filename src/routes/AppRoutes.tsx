import { Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import BulkImportPage from '../pages/BulkImportPage';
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
 * As of Slice #4 (work unit 11F-6), `/series` and `/media` are both wired to
 * real, admin-guarded backend endpoints: `GET/POST/PATCH /admin/series` (+
 * archive/unarchive/delete) for series management, and
 * `GET /admin/media` (all lifecycle states, with search/status/tier/category
 * filters) plus `PATCH /admin/media/:id`, `PATCH /admin/media/:id/access-tier`,
 * and the publish/unpublish routes for episode management. The one surface
 * that stays intentionally mocked is the byte-upload transfer inside the
 * "New episode" form — see `EpisodeUploadForm`'s own doc and the README's
 * real-vs-pending matrix.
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
          <Route path="/bulk-import" element={<BulkImportPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
