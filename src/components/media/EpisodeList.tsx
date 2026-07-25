import type { AdminMediaDto } from '../../lib/api';
import { resolveAccessTier } from '../../lib/media/free-tier';
import {
  availableRealTransition,
  type RealMediaTransition,
} from '../../lib/media/lifecycle-transitions';
import { AccessTierSelect } from './AccessTierSelect';
import { LifecycleBadge } from './LifecycleBadge';
import { TierBadge } from './TierBadge';

interface EpisodeListProps {
  episodes: readonly AdminMediaDto[];
  /** Id of the episode currently being published/unpublished, to disable its row's transition button while the mutation is in flight. */
  pendingTransitionId: string | null;
  onTransition: (
    episode: AdminMediaDto,
    transition: RealMediaTransition,
  ) => void;
  onEditMetadata: (episode: AdminMediaDto) => void;
  /** Id of the episode currently having its access tier updated. */
  pendingTierId: string | null;
  onTierChange: (
    episode: AdminMediaDto,
    tier: 'free' | 'premium' | null,
  ) => void;
}

const TRANSITION_LABELS: Record<RealMediaTransition, string> = {
  publish: 'Publish',
  unpublish: 'Unpublish',
};

/**
 * The admin inventory table — REAL as of Slice #4 (work unit 11F-6), sourced
 * from `GET /admin/media` (ALL lifecycle states, unlike the old
 * published-only `GET /videos/feed`). Each row's lifecycle state and access
 * tier are the real `AdminMediaDto` values; the publish/unpublish action
 * offered is whichever real transition (`availableRealTransition`) is valid
 * from that row's current state, and the tier control writes the real
 * `PATCH /admin/media/:id/access-tier`.
 */
export function EpisodeList({
  episodes,
  pendingTransitionId,
  onTransition,
  onEditMetadata,
  pendingTierId,
  onTierChange,
}: EpisodeListProps) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[720px] text-left text-sm">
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
            const isTransitioning = pendingTransitionId === episode.id;
            const isChangingTier = pendingTierId === episode.id;
            const transition = availableRealTransition(episode.lifecycleState);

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
                  <LifecycleBadge state={episode.lifecycleState} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-col items-start gap-1">
                    <TierBadge tier={resolveAccessTier(episode)} />
                    <AccessTierSelect
                      episodeTitle={episode.title}
                      value={episode.accessTierOverride}
                      disabled={isChangingTier}
                      onChange={(tier) => onTierChange(episode, tier)}
                    />
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-2">
                    {transition ? (
                      <button
                        type="button"
                        onClick={() => onTransition(episode, transition)}
                        disabled={isTransitioning}
                        className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isTransitioning
                          ? 'Working…'
                          : TRANSITION_LABELS[transition]}
                      </button>
                    ) : null}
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
