import { Route, Routes } from 'react-router-dom';
import DashboardPage from '../pages/DashboardPage';
import LoginPage from '../pages/LoginPage';
import { RequireAdmin } from './RequireAdmin';

/**
 * The minimal route tree for the foundation scaffold:
 *   - `/login`  — public placeholder (real login in A2)
 *   - `/`       — protected placeholder behind the `RequireAdmin` wrapper
 *
 * Feature routes (series, episodes, upload) are added in A3+.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAdmin />}>
        <Route path="/" element={<DashboardPage />} />
      </Route>
    </Routes>
  );
}
