/**
 * Poster/cover state derivation for a `Series`.
 *
 * Lives here rather than beside `SeriesPosterFrame` so the frame component and
 * the text that accompanies it (`SeriesCard`'s `Poster` row) both derive state
 * from ONE definition — a whitespace-only key must never produce a frame that
 * says "no poster" next to a blank-looking key. Keeping it out of the component
 * file also keeps that file component-only, which React Fast Refresh requires.
 */

/**
 * Whether a series has poster artwork attached.
 *
 * Note this reports whether a *key is set*, not whether artwork is displayable:
 * the admin API returns only the opaque `coverImageKey`, never a signed URL, so
 * nothing in this dashboard can render the artwork itself. See
 * `docs/series-poster-contract-gap.md`.
 */
export function hasPosterArtwork(coverImageKey: string | null): boolean {
  return coverImageKey !== null && coverImageKey.trim().length > 0;
}
