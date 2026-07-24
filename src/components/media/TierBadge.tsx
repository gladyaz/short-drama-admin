import type { EpisodeTier } from '../../lib/media/free-tier';

interface TierBadgeProps {
  tier: EpisodeTier;
}

/**
 * Free/Premium indicator — DERIVED, DISPLAY-ONLY (see
 * `src/lib/media/free-tier.ts`). Never editable from this badge; there is no
 * per-episode override endpoint on the backend.
 */
export function TierBadge({ tier }: TierBadgeProps) {
  const isFree = tier === 'free';
  const style = isFree
    ? 'border-success/50 text-success'
    : 'border-primary/50 text-primary';

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${style}`}
    >
      {isFree ? 'Free' : 'Premium'}
    </span>
  );
}
