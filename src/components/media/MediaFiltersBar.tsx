import { useState } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import type { MediaLifecycleState } from '../../lib/api';
import {
  EMPTY_MEDIA_FILTERS,
  type MediaFiltersState,
} from '../../lib/media/media-filters';
import { PHONE_ONLY_QUERY } from '../layout/breakpoints';
import { Button } from '../ui/Button';

const STATUS_OPTIONS: ReadonlyArray<{
  value: MediaLifecycleState | '';
  label: string;
}> = [
  { value: '', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'ready', label: 'Ready' },
  { value: 'published', label: 'Published' },
  { value: 'unpublished', label: 'Unpublished' },
  { value: 'failed', label: 'Failed' },
];

/**
 * The backend's `tier` filter is an exact match on the DB-backed
 * `accessTierOverride` — it does NOT match rows whose override is "Default"
 * even when their effective access agrees (contract: "does NOT re-derive
 * from `episodeNumber`"). Labeled in override terms ("Force Free", not
 * "Free") so it can't read as filtering by what users currently receive.
 */
const TIER_OPTIONS: ReadonlyArray<{
  value: 'free' | 'premium' | '';
  label: string;
}> = [
  { value: '', label: 'All overrides' },
  { value: 'free', label: 'Force Free' },
  { value: 'premium', label: 'Force Premium' },
];

interface MediaFiltersBarProps {
  filters: MediaFiltersState;
  onChange: (filters: MediaFiltersState) => void;
}

const FILTERS_PANEL_ID = 'media-filters-panel';

/**
 * The real `GET /admin/media` filter controls (work unit 11F-6): `search`
 * (substring across title/caption/channelName), `status` (exact lifecycle
 * state), `tier` (exact match on the DB-backed `accessTierOverride`),
 * `category` (exact match), and `seriesId` (exact match — pre-filled when
 * navigated here from a Series card's "View episodes" link). Every field is
 * sent as-is to `fetchAdminMediaList`, which itself omits a filter that is
 * blank/whitespace-only (so clearing the search box sends no `search` param
 * at all).
 *
 * Collapsible on phone widths (11C-R3): five controls stacked vertically eat
 * a lot of scroll real estate on a phone before the operator ever reaches the
 * episode list below, so below `md` the controls collapse behind a
 * "Show filters" disclosure toggle instead of always rendering open.
 * `PHONE_ONLY_QUERY` (`useMediaQuery`, default `false`) gates that
 * collapse — so the DEFAULT render (no viewport ever picked, exactly what
 * every existing `App.media.test.tsx` test does) and every `sm`/`md`+ render
 * keep rendering the controls open/unconditional, identical to before this
 * unit. Only below `md` does the extra toggle button — and the collapsed
 * initial state — appear at all.
 */
export function MediaFiltersBar({ filters, onChange }: MediaFiltersBarProps) {
  const isPhone = useMediaQuery(PHONE_ONLY_QUERY);
  const [isExpanded, setIsExpanded] = useState(false);

  function update(partial: Partial<MediaFiltersState>): void {
    onChange({ ...filters, ...partial });
  }

  const controls = (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      <label className="flex flex-col gap-1.5 text-sm text-text sm:w-64">
        <span className="sr-only">Search episodes</span>
        <input
          type="search"
          placeholder="Search title, caption, or channel"
          aria-label="Search episodes"
          value={filters.search}
          onChange={(event) => update({ search: event.target.value })}
          className="min-h-11 rounded-md border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm text-text">
        <span className="sr-only">Filter by status</span>
        <select
          aria-label="Filter by status"
          value={filters.status}
          onChange={(event) =>
            update({ status: event.target.value as MediaLifecycleState | '' })
          }
          className="min-h-11 rounded-md border border-border bg-surface px-3 py-2 text-text focus:border-primary focus:outline-none"
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5 text-sm text-text">
        <span className="sr-only">Filter by access override</span>
        <select
          aria-label="Filter by access override"
          value={filters.tier}
          onChange={(event) =>
            update({ tier: event.target.value as 'free' | 'premium' | '' })
          }
          className="min-h-11 rounded-md border border-border bg-surface px-3 py-2 text-text focus:border-primary focus:outline-none"
        >
          {TIER_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5 text-sm text-text sm:w-40">
        <span className="sr-only">Filter by category (exact match)</span>
        <input
          type="text"
          placeholder="Category (exact)"
          aria-label="Filter by category (exact match)"
          value={filters.category}
          onChange={(event) => update({ category: event.target.value })}
          className="min-h-11 rounded-md border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm text-text sm:w-48">
        <span className="sr-only">Filter by series ID</span>
        <input
          type="text"
          placeholder="Series ID (exact)"
          aria-label="Filter by series ID"
          value={filters.seriesId}
          onChange={(event) => update({ seriesId: event.target.value })}
          className="min-h-11 rounded-md border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
        />
      </label>

      {filters.search ||
      filters.status ||
      filters.tier ||
      filters.category ||
      filters.seriesId ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => onChange(EMPTY_MEDIA_FILTERS)}
        >
          Clear filters
        </Button>
      ) : null}
    </div>
  );

  if (!isPhone) {
    return controls;
  }

  return (
    <div className="flex flex-col gap-3">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-expanded={isExpanded}
        aria-controls={FILTERS_PANEL_ID}
        onClick={() => setIsExpanded((current) => !current)}
        className="self-start"
      >
        {isExpanded ? 'Hide filters' : 'Show filters'}
      </Button>
      {isExpanded ? <div id={FILTERS_PANEL_ID}>{controls}</div> : null}
    </div>
  );
}
