import {
  OVERRIDE_DEFAULT_LABEL,
  OVERRIDE_FORCE_LABELS,
  type AccessTierOverride,
} from '../../lib/media/access-tier';

interface AccessTierSelectProps {
  episodeTitle: string;
  /** The raw `AdminMediaDto.accessTierOverride` — `null` means "Default" (backend policy decides). */
  value: AccessTierOverride;
  disabled?: boolean;
  /** `sm` in the table cell, `md` in the phone card — mirrors `EpisodeRowActions`'s `Button` sizing. Both keep the 44px touch-target floor; only padding and type scale differ. */
  size?: 'sm' | 'md';
  onChange: (tier: AccessTierOverride) => void;
}

const DEFAULT_OPTION_VALUE = 'default';

// `min-h-11` (44px) is applied at BOTH sizes, matching the `Button`
// primitive's documented rule: `sm` shrinks horizontal padding and font only,
// never the tappable height. Only the padding/type scale differs between the
// table cell and the phone card.
const SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'min-h-11 px-2 py-1 text-xs',
  md: 'min-h-11 px-3 py-2 text-sm',
};

/**
 * The override POLICY control — writes the real
 * `PATCH /admin/media/:id/access-tier` (`{ tier: 'free' | 'premium' | null }`)
 * and exposes exactly the three backend-supported states, in human terms:
 *
 *   - "Default"       -> `null`      (backend default policy decides)
 *   - "Force Free"    -> `'free'`    (pins Free regardless of the default)
 *   - "Force Premium" -> `'premium'` (pins Premium regardless of the default)
 *
 * What users actually receive right now is NOT shown here — that is the
 * `TierBadge` ("Effective access") rendered above this select in
 * `EpisodeTierControl`, always fed by the backend-resolved
 * `AdminMediaDto.accessTier`.
 */
export function AccessTierSelect({
  episodeTitle,
  value,
  disabled,
  size = 'sm',
  onChange,
}: AccessTierSelectProps) {
  return (
    <select
      aria-label={`Access override for ${episodeTitle}`}
      value={value ?? DEFAULT_OPTION_VALUE}
      disabled={disabled}
      onChange={(event) => {
        const next = event.target.value;
        onChange(
          next === DEFAULT_OPTION_VALUE ? null : (next as 'free' | 'premium'),
        );
      }}
      className={`rounded-md border border-border bg-background text-text focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${SIZE_CLASSES[size]}`}
    >
      <option value={DEFAULT_OPTION_VALUE}>{OVERRIDE_DEFAULT_LABEL}</option>
      <option value="free">{OVERRIDE_FORCE_LABELS.free}</option>
      <option value="premium">{OVERRIDE_FORCE_LABELS.premium}</option>
    </select>
  );
}
