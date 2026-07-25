import type { EpisodeTier } from '../../lib/media/free-tier';

interface TierBadgeProps {
  tier: EpisodeTier;
}

/**
 * Free/Premium indicator: the EFFECTIVE tier
 * (`src/lib/media/free-tier.ts`'s `resolveAccessTier`) — read-only display.
 * The actual override is set via `AccessTierSelect` alongside this badge in
 * `EpisodeList`. Carries an `aria-label` distinct from its visible text so
 * tests can query it unambiguously even though `AccessTierSelect` renders
 * "Free"/"Premium" option text in the same table cell.
 */
export function TierBadge({ tier }: TierBadgeProps) {
  const isFree = tier === 'free';
  const style = isFree
    ? 'border-success/50 text-success'
    : 'border-primary/50 text-primary';
  const label = isFree ? 'Free' : 'Premium';

  return (
    <span
      aria-label={`Effective tier: ${label}`}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${style}`}
    >
      {label}
    </span>
  );
}
