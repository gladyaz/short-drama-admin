import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { SeriesWithCoverDto } from '../../lib/api';
import { ADMIN_ROLE, can } from '../../lib/auth/capabilities';
import { SeriesPosterFrame } from './SeriesPosterFrame';

interface SeriesCardProps {
  series: SeriesWithCoverDto;
  onEdit: (series: SeriesWithCoverDto) => void;
  onArchive: (series: SeriesWithCoverDto) => void;
  onUnarchive: (series: SeriesWithCoverDto) => void;
  onDelete: (series: SeriesWithCoverDto) => void;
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
 * 11F-6), backed by `GET /admin/series`.
 *
 * POSTER PRESENTATION. The frame is a stable 2:3 portrait, matching the
 * mobile Discover poster format, so every card keeps the same shape whether
 * or not artwork exists. Real artwork now renders here: `GET /admin/series`
 * returns `SeriesWithCoverDto`, whose `coverUrl` is a signed R2 GET URL the
 * backend mints (or `null`), correctly including archived and episode-less
 * series. The opaque `coverImageKey` is never used as an image source, and a
 * `coverUrl` that fails to load falls back to the branded placeholder rather
 * than a broken-image icon.
 *
 * Cover state is ALSO conveyed textually — the `Poster` row in the definition
 * list below, always rendered in both states — so it is never carried by
 * imagery or color alone. The frame is decorative (`aria-hidden`) because it
 * precedes the title in DOM order; that row is the channel a screen reader
 * announces.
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
      <div className="flex flex-1 flex-col gap-2 p-4">
        {/* The poster sits beside the whole text column, not just the title,
            so the 2:3 frame's height is used rather than leaving dead space. */}
        <div className="flex gap-3">
          <SeriesPosterFrame
            imageUrl={series.coverUrl}
            alt={`Poster for ${series.title}`}
            decorative
          />

          <div className="flex min-w-0 flex-1 flex-col gap-2">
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
              <p className="truncate text-xs text-text-muted">
                ID: {series.id}
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-text-secondary">
              <div>
                <dt className="text-text-muted">Sort order</dt>
                <dd>{series.sortOrder}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Poster</dt>
                {/* The canonical, screen-reader-facing statement of poster
                    state — the frame itself is decorative and `aria-hidden`,
                    so this must always render, in words, in both states. The
                    opaque storage key is deliberately NOT shown: it is
                    meaningless to an operator now that artwork renders. */}
                <dd>{series.coverUrl === null ? 'Not set' : 'Uploaded'}</dd>
              </div>
            </dl>
          </div>
        </div>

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
