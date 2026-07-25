import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Protected home route. Renders inside `AppShell` (11C-A3), which already
 * supplies the header (signed-in admin email + logout) and primary nav, so
 * this page only owns its own content — a welcome message plus quick links
 * into Series (11C-A4) and Episodes/Media (11C-A5), both real now.
 */
export default function DashboardPage() {
  const { user } = useAuth();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold text-text">Dashboard</h1>
        <p className="mt-2 text-sm text-text-secondary">
          {user ? `Welcome back, ${user.email}.` : 'Welcome.'} Use the
          navigation to manage series and episodes.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          to="/series"
          className="rounded-lg border border-border bg-surface p-4 transition-colors hover:border-primary"
        >
          <h2 className="text-base font-semibold text-text">Series</h2>
          <p className="mt-1 text-sm text-text-secondary">
            Create, edit, archive, and delete series metadata.
          </p>
        </Link>
        <Link
          to="/media"
          className="rounded-lg border border-border bg-surface p-4 transition-colors hover:border-primary"
        >
          <h2 className="text-base font-semibold text-text">
            Episodes / Media
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Browse, search, and filter the full media inventory; edit metadata,
            tier, and lifecycle state.
          </p>
        </Link>
      </div>
    </div>
  );
}
