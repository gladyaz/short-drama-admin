import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { SeriesDto } from '../../lib/api';
import { ADMIN_ROLE, can } from '../../lib/auth/capabilities';

interface SeriesCardProps {
  series: SeriesDto;
  onEdit: (series: SeriesDto) => void;
  onArchive: (series: SeriesDto) => void;
  onUnarchive: (series: SeriesDto) => void;
  onDelete: (series: SeriesDto) => void;
  isArchiving: boolean;
  isUnarchiving: boolean;
  isDeleting: boolean;
  /** Set by the parent when the real `DELETE` was refused with 409 SERIES_HAS_PUBLISHED_EPISODES (or any other delete failure) for this series. */
  deleteErrorMessage?: string;
  /**
   * The current session's `GET /admin/whoami` role (11C-R5), used to gate
   * Edit/Archive/Delete behind `can(...)`. Optional and defaults to
   * `"admin"` so every existing render of this card (which never passed a
   * role before this slice) keeps showing every action, unchanged. The real
   * caller (`SeriesPage`) always passes the real `useAuth().role` — omitting
   * it is a test-only convenience.
   */
  role?: string | null;
}

/**
 * One series card in the Series list — REAL as of Slice #4 (work unit
 * 11F-6), backed by `GET /admin/series`. There is no series-level cover
 * *image URL* on the backend (only an opaque `coverImageKey`, no public CDN
 * URL-building convention documented for it), so the cover area always
 * renders a styled placeholder — never a fabricated image — and shows the
 * raw key as text when present.
 *
 * Delete requires an explicit two-step in-place confirmation (never a native
 * `window.confirm`, so it stays fully testable) before the real
 * `DELETE /admin/series/:id` is called.
 */
export function SeriesCard({
  series,
  onEdit,
  onArchive,
  onUnarchive,
  onDelete,
  isArchiving,
  isUnarchiving,
  isDeleting,
  deleteErrorMessage,
  role = ADMIN_ROLE,
}: SeriesCardProps) {
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const isArchived = series.archivedAt !== null;
  const canEdit = can('series:edit', role);
  const canArchive = can('series:archive', role);
  const canDelete = can('series:delete', role);

  function handleConfirmDelete(): void {
    setIsConfirmingDelete(false);
    onDelete(series);
  }

  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <div
        aria-hidden="true"
        className="flex aspect-video items-center justify-center bg-surface-muted text-xs font-medium uppercase tracking-wide text-text-muted"
      >
        No cover
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-semibold text-text">
              {series.title}
            </h3>
            {isArchived ? (
              <span className="inline-flex items-center rounded-full border border-warning/50 px-2 py-0.5 text-xs font-medium text-warning">
                Archived
              </span>
            ) : null}
          </div>
          <p className="truncate text-xs text-text-muted">ID: {series.id}</p>
        </div>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-text-secondary">
          <div>
            <dt className="text-text-muted">Sort order</dt>
            <dd>{series.sortOrder}</dd>
          </div>
          {series.coverImageKey ? (
            <div className="col-span-2">
              <dt className="text-text-muted">Cover key</dt>
              <dd className="break-all">{series.coverImageKey}</dd>
            </div>
          ) : null}
        </dl>

        <Link
          to={`/media?seriesId=${encodeURIComponent(series.id)}`}
          className="text-sm font-medium text-primary hover:underline"
        >
          View episodes
        </Link>

        {deleteErrorMessage ? (
          <p role="alert" className="text-xs text-error">
            {deleteErrorMessage}
          </p>
        ) : null}

        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          {canEdit ? (
            <button
              type="button"
              onClick={() => onEdit(series)}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted"
            >
              Edit
            </button>
          ) : null}

          {canArchive ? (
            isArchived ? (
              <button
                type="button"
                onClick={() => onUnarchive(series)}
                disabled={isUnarchiving}
                className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isUnarchiving ? 'Unarchiving…' : 'Unarchive'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onArchive(series)}
                disabled={isArchiving}
                className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isArchiving ? 'Archiving…' : 'Archive'}
              </button>
            )
          ) : null}

          {canDelete ? (
            isConfirmingDelete ? (
              <>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                  className="rounded-md border border-error/50 px-3 py-1.5 text-xs font-medium text-error transition-colors hover:bg-error/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isDeleting ? 'Deleting…' : 'Confirm delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsConfirmingDelete(false)}
                  disabled={isDeleting}
                  className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setIsConfirmingDelete(true)}
                className="rounded-md border border-error/50 px-3 py-1.5 text-xs font-medium text-error transition-colors hover:bg-error/10"
              >
                Delete
              </button>
            )
          ) : null}
        </div>
      </div>
    </article>
  );
}
