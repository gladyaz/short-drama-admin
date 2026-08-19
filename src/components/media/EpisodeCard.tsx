import type { AdminMediaDto } from '../../lib/api';
import type { EpisodeRowModel } from '../../lib/media/episode-row-model';
import type { RealMediaTransition } from '../../lib/media/lifecycle-transitions';
import { EpisodeRowActions, EpisodeTierControl } from './EpisodeList';
import { LifecycleBadge } from './LifecycleBadge';

interface EpisodeCardProps {
  row: EpisodeRowModel;
  onTransition: (
    episode: AdminMediaDto,
    transition: RealMediaTransition,
  ) => void;
  onEditMetadata: (episode: AdminMediaDto) => void;
  onTierChange: (
    episode: AdminMediaDto,
    tier: 'free' | 'premium' | null,
  ) => void;
  /** Forwarded to `EpisodeRowActions`/`EpisodeTierControl` — see `EpisodeListProps.role`'s doc (11C-R5). */
  role?: string | null;
}

/**
 * Below-`md` stand-in for one `<tr>` of `EpisodeList`'s table (11C-R2):
 * title, episode number, category, lifecycle state, tier controls, and row
 * actions, stacked vertically inside a single card so a phone viewport never
 * needs the table's `overflow-x-auto` sideways scroll to reach the Tier or
 * Actions columns.
 *
 * Deliberately renders the SAME `EpisodeRowActions` / `EpisodeTierControl`
 * components (and consumes the SAME `EpisodeRowModel`, computed once per
 * episode by `EpisodeList`) as the table row — the publish/unpublish
 * transition, edit-metadata trigger, and tier-change handler are wired up in
 * exactly one place, never duplicated or forked here.
 */
export function EpisodeCard({
  row,
  onTransition,
  onEditMetadata,
  onTierChange,
  role,
}: EpisodeCardProps) {
  const { episode } = row;

  return (
    <article className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-xs uppercase tracking-wide text-text-muted">
            Episode {episode.episodeNumber}
          </span>
          <p className="truncate text-sm font-medium text-text">
            {episode.title}
          </p>
          <span className="text-xs text-text-secondary">
            {episode.category}
          </span>
        </div>
        <LifecycleBadge state={episode.lifecycleState} />
      </div>

      <EpisodeTierControl
        row={row}
        size="md"
        onTierChange={onTierChange}
        role={role}
      />

      <EpisodeRowActions
        row={row}
        size="md"
        role={role}
        onTransition={onTransition}
        onEditMetadata={onEditMetadata}
      />
    </article>
  );
}
