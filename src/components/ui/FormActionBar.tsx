import type { ReactNode } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { PHONE_ONLY_QUERY } from '../layout/breakpoints';

interface FormActionBarProps {
  children: ReactNode;
  className?: string;
}

/**
 * Wraps a form/detail-view's primary action row — Save/Cancel
 * (`EpisodeMetadataForm`, `SeriesForm`), Create draft/Cancel and
 * Cancel-upload/Retry-upload/Close (`EpisodeUploadForm`), or Publish/
 * Unpublish (`ManageMediaPanel`) — so it becomes a thumb-reachable,
 * safe-area-padded sticky bottom bar on phone widths (11C-R3), while staying
 * in its normal inline position at `sm`/`md`+, identical to how every one of
 * those rows rendered before this unit.
 *
 * Every caller's action row lives inside a `rounded-lg border ... p-4` panel
 * (`EpisodeMetadataForm`, `SeriesForm`, `EpisodeUploadForm`,
 * `ManageMediaPanel` all share that exact wrapper), so `-mx-4 -mb-4` cancels
 * precisely that panel's own padding — letting the sticky bar span the full
 * width of its panel and sit flush against the panel's bottom edge instead of
 * floating inset from it.
 *
 * Gated on `PHONE_ONLY_QUERY` (`useMediaQuery`, default `false`) rather than
 * a `sm:`-prefixed class: jsdom applies no CSS at all, so only a JS-driven
 * branch is assertable from a test, and defaulting to `false` keeps every
 * existing (viewport-agnostic) render on the pre-11C-R3 inline layout — the
 * same mechanism `EpisodeList` uses for its table/card split
 * (`src/components/media/EpisodeList.tsx`).
 */
export function FormActionBar({ children, className }: FormActionBarProps) {
  const isPhone = useMediaQuery(PHONE_ONLY_QUERY);

  const stickyClasses =
    'sticky bottom-0 z-10 -mx-4 -mb-4 flex-wrap border-t border-border bg-surface px-4 pb-safe pt-3';

  return (
    <div
      className={[
        'flex items-center gap-3',
        isPhone ? stickyClasses : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </div>
  );
}
