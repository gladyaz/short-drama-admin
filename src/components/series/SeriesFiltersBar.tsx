import { useState } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { PHONE_ONLY_QUERY } from '../layout/breakpoints';
import { Button } from '../ui/Button';

interface SeriesFiltersBarProps {
  query: string;
  onQueryChange: (query: string) => void;
  includeArchived: boolean;
  onIncludeArchivedChange: (includeArchived: boolean) => void;
}

const FILTERS_PANEL_ID = 'series-filters-panel';

/**
 * `SeriesPage`'s search + "Show archived" controls, extracted (11C-R3) so the
 * collapse-on-phone behavior mirrors `MediaFiltersBar` exactly. Below `md`,
 * these two controls collapse behind a "Show filters" disclosure toggle so
 * they don't push the series grid below the fold; the "New series" primary
 * action stays outside this component (rendered by `SeriesPage` itself),
 * always visible — it is a create action, not a filter.
 *
 * `PHONE_ONLY_QUERY` (`useMediaQuery`, default `false`) gates the
 * collapse — so the DEFAULT render (no viewport ever picked, exactly what
 * every existing `App.series.test.tsx` test does) and every `sm`/`md`+ render
 * keep rendering the controls open/unconditional, identical to before this
 * unit.
 */
export function SeriesFiltersBar({
  query,
  onQueryChange,
  includeArchived,
  onIncludeArchivedChange,
}: SeriesFiltersBarProps) {
  const isPhone = useMediaQuery(PHONE_ONLY_QUERY);
  const [isExpanded, setIsExpanded] = useState(false);

  const controls = (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <label className="flex flex-col gap-1.5 text-sm text-text sm:w-64">
        <span className="sr-only">Search series</span>
        <input
          type="search"
          placeholder="Search by title or ID"
          aria-label="Search series"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          className="min-h-11 rounded-md border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
        />
      </label>

      <label className="flex items-center gap-2 text-sm text-text">
        <input
          type="checkbox"
          checked={includeArchived}
          onChange={(event) => onIncludeArchivedChange(event.target.checked)}
          className="h-4 w-4 rounded border-border"
        />
        Show archived
      </label>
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
