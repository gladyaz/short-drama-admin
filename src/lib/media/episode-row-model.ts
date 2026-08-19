import type { AdminMediaDto } from '../api';
import type { EpisodeTier } from './access-tier';
import {
  availableRealTransition,
  type RealMediaTransition,
} from './lifecycle-transitions';

/**
 * Per-episode derived state shared by BOTH `EpisodeList` render paths (the
 * `md`+ table and the below-`md` card list, 11C-R2), computed exactly once
 * per episode regardless of which layout consumes it — the single source of
 * truth that keeps the publish/unpublish transition and effective tier from
 * ever forking between the two layouts.
 *
 * Lives outside `EpisodeList.tsx`/`EpisodeCard.tsx` (rather than as a
 * component-file export) so those files can export components only, letting
 * `react-refresh/only-export-components` verify that.
 */
export interface EpisodeRowModel {
  episode: AdminMediaDto;
  isTransitioning: boolean;
  isChangingTier: boolean;
  transition: RealMediaTransition | null;
  /**
   * The backend-resolved `AdminMediaDto.accessTier`, passed through as-is —
   * NOT derived client-side. `episodeNumber` and `accessTierOverride` play
   * no part here; only the backend knows (and reports) the effective result.
   */
  effectiveTier: EpisodeTier;
}

export function buildRowModel(
  episode: AdminMediaDto,
  pendingTransitionId: string | null,
  pendingTierId: string | null,
): EpisodeRowModel {
  return {
    episode,
    isTransitioning: pendingTransitionId === episode.id,
    isChangingTier: pendingTierId === episode.id,
    transition: availableRealTransition(episode.lifecycleState),
    effectiveTier: episode.accessTier,
  };
}
