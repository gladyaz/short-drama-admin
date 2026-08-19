import type { AdminMediaDto } from '../api';

/**
 * Access-tier PRESENTATION vocabulary — labels only, zero policy.
 *
 * Since backend checkpoint `3c72516`, `AdminMediaDto` carries both concepts
 * on the wire, so this client no longer derives anything:
 *
 *   - `accessTier` — the EFFECTIVE result (what users currently receive),
 *     resolved by the backend's authoritative `resolveAccessTier`.
 *   - `accessTierOverride` — the admin POLICY input: `null` = "Default"
 *     (backend policy decides), `'free'`/`'premium'` = forced.
 *
 * The old `free-tier.ts` mirror of the backend's
 * `episodeNumber > FREE_EPISODE_LIMIT` fallback is deleted with this module's
 * introduction: `episodeNumber` must never own tier presentation, and the
 * backend constant must never need re-syncing here again.
 */

export type EpisodeTier = AdminMediaDto['accessTier'];
export type AccessTierOverride = AdminMediaDto['accessTierOverride'];

export const EFFECTIVE_TIER_LABELS: Record<EpisodeTier, string> = {
  free: 'Free',
  premium: 'Premium',
};

export const OVERRIDE_DEFAULT_LABEL = 'Default';
export const OVERRIDE_FORCE_LABELS: Record<EpisodeTier, string> = {
  free: 'Force Free',
  premium: 'Force Premium',
};

/**
 * Human-facing label for an override state: `null` never leaks to the UI —
 * it reads as "Default" (backend policy decides, which is NOT the same as
 * Free); a set override reads as "Force Free"/"Force Premium" so it is clear
 * the value pins the result regardless of the backend default.
 */
export function overrideLabel(override: AccessTierOverride): string {
  return override === null
    ? OVERRIDE_DEFAULT_LABEL
    : OVERRIDE_FORCE_LABELS[override];
}
