import { hasPosterArtwork } from '../../lib/series/poster-state';

/**
 * The stable 2:3 portrait poster frame used wherever a series' cover art is
 * presented in the admin dashboard.
 *
 * 2:3 matches the mobile Discover poster format. `self-start` is load-bearing,
 * not cosmetic: inside a flex row the default `align-items: stretch` gives the
 * frame a definite cross size, which silently overrides `aspect-ratio` and
 * would let a taller sibling stretch the frame out of ratio.
 *
 * IMPORTANT — this frame never renders an actual image, because the admin API
 * cannot currently supply one. `SeriesDto` (`GET /admin/series`) carries only
 * `coverImageKey`, an opaque R2 object key that is unusable in an `<img>`
 * without credentials to sign it; a signed `coverUrl` exists only on the
 * public `GET /series` contract. Rendering a placeholder is therefore the
 * truthful presentation, not a stand-in for artwork that could have been
 * fetched. See `docs/series-poster-contract-gap.md` for the backend change
 * that would let this frame show real artwork.
 *
 * ACCESSIBILITY. The frame is `aria-hidden` — deliberately decorative. It sits
 * before the series title in DOM order, so announcing it would make every card
 * in a long list read its poster state before the admin knows which series
 * they are on. The canonical, screen-reader-facing channel is the `Poster key`
 * row `SeriesCard` renders in words. For sighted users the two states differ
 * by glyph and border style (not by color alone): a solid border with an image
 * glyph when artwork is attached, a dashed border with a slashed glyph when it
 * is not.
 */

interface SeriesPosterFrameProps {
  /** `SeriesDto.coverImageKey` — an opaque storage key, never a URL. */
  coverImageKey: string | null;
}

export function SeriesPosterFrame({ coverImageKey }: SeriesPosterFrameProps) {
  const hasCover = hasPosterArtwork(coverImageKey);

  return (
    <div
      aria-hidden="true"
      data-poster-state={hasCover ? 'set' : 'empty'}
      className={`flex aspect-[2/3] w-16 shrink-0 self-start items-center justify-center rounded-md border bg-surface-muted ${
        hasCover ? 'border-primary/50' : 'border-dashed border-border'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`h-6 w-6 ${hasCover ? 'text-primary' : 'text-text-muted'}`}
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m21 15-4.5-4.5L7 21" />
        {/* Empty state adds a slash across the glyph, so the two states are
            distinguishable without perceiving color. */}
        {hasCover ? null : <path d="M3 3l18 18" />}
      </svg>
    </div>
  );
}
