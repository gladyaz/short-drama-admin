import type { VideoResponseDto } from '../../lib/api';
import { deriveEpisodeTier } from '../../lib/media/free-tier';
import { LifecycleBadge } from './LifecycleBadge';
import { TierBadge } from './TierBadge';

interface EpisodeListProps {
  episodes: readonly VideoResponseDto[];
  /** Id of the episode currently being unpublished, to disable its row's action while the mutation is in flight. */
  unpublishingId: string | null;
  onUnpublish: (episode: VideoResponseDto) => void;
  onEditMetadata: (episode: VideoResponseDto) => void;
}

/**
 * The flat, per-episode list (11C-A5), sourced from the real, published-only
 * `GET /videos/feed`. Every row's lifecycle state is hardcoded to
 * `published` rather than read from the feed row, because
 * `VideoResponseDto` (the public feed shape) has no `lifecycleState`
 * field — every row the feed returns is published by construction (see
 * `VideosService`, backend). The Free/Premium column is a derived display
 * only (`src/lib/media/free-tier.ts`); it is never editable here.
 */
export function EpisodeList({
  episodes,
  unpublishingId,
  onUnpublish,
  onEditMetadata,
}: EpisodeListProps) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-surface text-xs uppercase tracking-wide text-text-muted">
            <th scope="col" className="px-4 py-3 font-medium">
              Ep.
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Title
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Category
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Lifecycle
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Tier
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          {episodes.map((episode) => {
            const isUnpublishing = unpublishingId === episode.id;
            return (
              <tr
                key={episode.id}
                className="border-b border-border/60 bg-surface last:border-b-0"
              >
                <td className="px-4 py-3 text-text-secondary">
                  {episode.episodeNumber}
                </td>
                <td className="px-4 py-3 font-medium text-text">
                  {episode.title}
                </td>
                <td className="px-4 py-3 text-text-secondary">
                  {episode.category}
                </td>
                <td className="px-4 py-3">
                  <LifecycleBadge state="published" />
                </td>
                <td className="px-4 py-3">
                  <TierBadge tier={deriveEpisodeTier(episode.episodeNumber)} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onUnpublish(episode)}
                      disabled={isUnpublishing}
                      className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isUnpublishing ? 'Unpublishing…' : 'Unpublish'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditMetadata(episode)}
                      className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted"
                    >
                      Edit metadata
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
