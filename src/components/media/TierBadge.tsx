import {
  EFFECTIVE_TIER_LABELS,
  type EpisodeTier,
} from '../../lib/media/access-tier';

interface TierBadgeProps {
  tier: EpisodeTier;
}

/**
 * Free/Premium indicator for the EFFECTIVE access tier — the backend-resolved
 * `AdminMediaDto.accessTier` (what users currently receive), read-only.
 * The override policy is set via `AccessTierSelect` alongside this badge in
 * `EpisodeList`. Carries an `aria-label` ("Effective access: …") distinct
 * from the select's accessible name ("Access override for …") so a screen
 * reader can always tell the result apart from the policy, and the meaning
 * is carried by the text, never by the border color alone.
 */
export function TierBadge({ tier }: TierBadgeProps) {
  const isFree = tier === 'free';
  const style = isFree
    ? 'border-success/50 text-success'
    : 'border-primary/50 text-primary';
  const label = EFFECTIVE_TIER_LABELS[tier];

  return (
    // `role="img"` makes this an atomic, explicitly-named element: `aria-label`
    // is not valid on a roleless generic span, and the role also stops a
    // screen reader announcing the label and the inner text back to back
    // ("Effective access: Free" then "Free"). Unlike `role="status"` it
    // creates no live region, so paginating a 20-row table cannot fire a
    // burst of announcements.
    <span
      role="img"
      aria-label={`Effective access: ${label}`}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${style}`}
    >
      {label}
    </span>
  );
}
