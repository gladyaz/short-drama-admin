import type { AdminSeriesSummary } from '../../lib/series/group-videos';

interface SeriesCardProps {
  series: AdminSeriesSummary;
  onEdit: (series: AdminSeriesSummary) => void;
}

/**
 * One series card in the Series list (11C-A4). There is no series-level
 * cover image concept on the backend, so the cover area always renders a
 * styled placeholder — never a fabricated image. The episode count and
 * status line both reflect published episodes only, since
 * `GET /videos/feed` never returns draft/unpublished/failed media.
 */
export function SeriesCard({ series, onEdit }: SeriesCardProps) {
  const episodeLabel = series.episodeCount === 1 ? 'episode' : 'episodes';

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
          <h3 className="truncate text-base font-semibold text-text">
            {series.title}
          </h3>
          <p className="truncate text-xs text-text-muted">ID: {series.id}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-border px-2 py-0.5 text-text-secondary">
            {series.category}
          </span>
          <span className="text-text-secondary">
            {series.episodeCount} {episodeLabel}
          </span>
        </div>

        <p className="text-sm text-text-secondary">
          {series.episodeCount} published {episodeLabel}
        </p>

        <button
          type="button"
          onClick={() => onEdit(series)}
          className="mt-auto self-start rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted"
        >
          Edit
        </button>
      </div>
    </article>
  );
}
