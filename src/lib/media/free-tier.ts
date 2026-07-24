/**
 * Free/Premium tier — DERIVED, DISPLAY-ONLY (11C-A5).
 *
 * `FREE_EPISODE_LIMIT` is mirrored READ-ONLY from the backend's
 * `src/entitlements/entitlement.constants.ts` (Phase 10, work units 10-B2/
 * 10-B3) purely so the admin dashboard can show an operator which tier an
 * episode falls into. There is no per-episode Free/Premium override endpoint
 * on the backend (see `DECISIONS.md`, "Phase 11 credential-independent Slice
 * #2 approved..."), so this value must never be edited by an operator through
 * this UI, and this module must never be changed to alter monetization rules
 * — only kept in sync if the backend constant itself changes.
 */
export const FREE_EPISODE_LIMIT = 5;

export type EpisodeTier = 'free' | 'premium';

/**
 * Mirrors the backend's own free/premium split (episodes `1..FREE_EPISODE_LIMIT`
 * are free; anything above requires an entitlement) — see
 * `VideosController`'s stream guard on the backend. Purely a display
 * derivation; it never persists or overrides anything.
 */
export function deriveEpisodeTier(episodeNumber: number): EpisodeTier {
  return episodeNumber <= FREE_EPISODE_LIMIT ? 'free' : 'premium';
}
