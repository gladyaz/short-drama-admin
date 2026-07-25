interface AccessTierSelectProps {
  episodeTitle: string;
  /** The raw `AdminMediaDto.accessTierOverride` — `null` means "default" (no override). */
  value: 'free' | 'premium' | null;
  disabled?: boolean;
  onChange: (tier: 'free' | 'premium' | null) => void;
}

const DEFAULT_OPTION_VALUE = 'default';

/**
 * Free/Premium override control — REAL as of Slice #4 (work unit 11F-6),
 * writing the real `PATCH /admin/media/:id/access-tier`
 * (`{ tier: 'free' | 'premium' | null }`). Selecting "Default" clears the
 * override (`tier: null`), reverting to the episode-number-derived fallback
 * the backend itself falls back to.
 */
export function AccessTierSelect({
  episodeTitle,
  value,
  disabled,
  onChange,
}: AccessTierSelectProps) {
  return (
    <select
      aria-label={`Set access tier for ${episodeTitle}`}
      value={value ?? DEFAULT_OPTION_VALUE}
      disabled={disabled}
      onChange={(event) => {
        const next = event.target.value;
        onChange(
          next === DEFAULT_OPTION_VALUE ? null : (next as 'free' | 'premium'),
        );
      }}
      className="rounded-md border border-border bg-background px-2 py-1 text-xs text-text focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
    >
      <option value={DEFAULT_OPTION_VALUE}>Default</option>
      <option value="free">Free</option>
      <option value="premium">Premium</option>
    </select>
  );
}
