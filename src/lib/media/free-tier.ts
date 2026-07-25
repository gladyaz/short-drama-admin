/**
 * Free/Premium tier.
 *
 * As of Slice #4 (work unit 11F-6), the per-episode tier is REAL and
 * editable via `PATCH /admin/media/:id/access-tier`
 * (`src/lib/api/media.ts`'s `updateAccessTier`), and the effective value for
 * a given row comes from the backend's `AdminMediaDto.accessTierOverride`.
 *
 * `FREE_EPISODE_LIMIT` is still mirrored READ-ONLY from the backend's
 * `src/entitlements/entitlement.constants.ts` (Phase 10) — it is now used
 * only as the client-side mirror of the backend's own null-safety fallback
 * (`EntitlementsService.resolveEpisodePremium`): if a row's
 * `accessTierOverride` is somehow still `null` (every row is backfilled to a
 * non-null value in normal operation), the effective tier falls back to
 * `episodeNumber > FREE_EPISODE_LIMIT`. This module must never be changed to
 * alter monetization rules — only kept in sync if the backend constant
 * itself changes.
 */
export const FREE_EPISODE_LIMIT = 5;

export type EpisodeTier = 'free' | 'premium';

/** The `episodeNumber`-derived fallback tier — see the module doc above. */
export function deriveEpisodeTier(episodeNumber: number): EpisodeTier {
  return episodeNumber <= FREE_EPISODE_LIMIT ? 'free' : 'premium';
}

/**
 * The effective tier for a given row: the real, DB-backed
 * `accessTierOverride` when set, otherwise the `episodeNumber`-derived
 * fallback — mirrors the backend's own
 * `EntitlementsService.resolveEpisodePremium` precedence exactly.
 */
export function resolveAccessTier(media: {
  accessTierOverride: EpisodeTier | null;
  episodeNumber: number;
}): EpisodeTier {
  return media.accessTierOverride ?? deriveEpisodeTier(media.episodeNumber);
}
