import { useEffect, useState } from 'react';

/**
 * The stable 2:3 portrait poster frame used wherever a series' cover art is
 * presented in the admin dashboard.
 *
 * 2:3 matches the mobile Discover poster format. `self-start` is load-bearing,
 * not cosmetic: inside a flex row the default `align-items: stretch` gives the
 * frame a definite cross size, which silently overrides `aspect-ratio` and
 * would let a taller sibling stretch the frame out of ratio (verified in a
 * browser — without it, a 132px-tall sibling produced a 64x200 frame).
 *
 * The image is rendered with `object-cover` inside a fixed-ratio, clipped box,
 * so artwork of any aspect ratio is cropped — never stretched or distorted.
 *
 * `imageUrl` may be either an authoritative server `coverUrl` (a presigned R2
 * GET URL) or a local `blob:` preview of a file the admin just picked. This
 * component deliberately does not know which: rendering is identical, and the
 * SAVED-vs-PENDING distinction is stated in words by the caller
 * (`SeriesPosterManager`), never by the frame's appearance alone.
 *
 * A remote image that fails to load (an expired presigned URL, a network blip,
 * a deleted object) falls back to the branded placeholder rather than leaving
 * the browser's broken-image icon.
 */

interface SeriesPosterFrameProps {
  /**
   * A displayable image URL, or `null` for "no artwork". NEVER a raw storage
   * key — an opaque `coverImageKey` is not usable as an image source.
   */
  imageUrl: string | null;
  /**
   * Alt text for real artwork, e.g. `Poster for Alpha Beginnings`. Ignored
   * when `decorative` is set, or when there is no artwork to describe.
   */
  alt: string;
  /** `thumbnail` for the Series list card; `panel` for the manage-poster panel. */
  size?: 'thumbnail' | 'panel';
  /**
   * Hide the frame from assistive tech entirely. Used by `SeriesCard`, whose
   * poster sits before the series title in DOM order and whose status is
   * already stated in words — announcing it there would make every card in a
   * long list read its poster state before naming the series.
   */
  decorative?: boolean;
}

const SIZE_CLASSES: Record<
  NonNullable<SeriesPosterFrameProps['size']>,
  string
> = {
  thumbnail: 'w-16',
  panel: 'w-32',
};

export function SeriesPosterFrame({
  imageUrl,
  alt,
  size = 'thumbnail',
  decorative = false,
}: SeriesPosterFrameProps) {
  const [didImageFail, setDidImageFail] = useState(false);

  // A new URL deserves a fresh attempt: without this, one failed load would
  // latch the fallback on forever, including after a successful re-upload.
  useEffect(() => {
    setDidImageFail(false);
  }, [imageUrl]);

  // A non-empty string, not merely `!== null`: a response missing the field
  // entirely (an older backend, a partial fixture) would otherwise render an
  // <img> with no src — exactly the broken-image icon this frame exists to
  // avoid.
  const hasUrl = typeof imageUrl === 'string' && imageUrl.length > 0;
  const showsImage = hasUrl && !didImageFail;

  return (
    <div
      {...(decorative ? { 'aria-hidden': 'true' } : {})}
      data-poster-state={showsImage ? 'set' : 'empty'}
      className={`flex aspect-[2/3] ${SIZE_CLASSES[size]} shrink-0 self-start items-center justify-center overflow-hidden rounded-md border bg-surface-muted ${
        showsImage ? 'border-border' : 'border-dashed border-border'
      }`}
    >
      {showsImage ? (
        <img
          src={imageUrl}
          alt={decorative ? '' : alt}
          onError={() => setDidImageFail(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-6 w-6 text-text-muted"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="m21 15-4.5-4.5L7 21" />
          {/* The slash marks "no artwork" with a shape, so the empty state is
              never distinguishable by color alone. */}
          <path d="M3 3l18 18" />
        </svg>
      )}
    </div>
  );
}
