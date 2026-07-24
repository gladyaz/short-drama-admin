import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { PageError } from '../components/PageError';
import { PageLoading } from '../components/PageLoading';
import { SeriesCard } from '../components/series/SeriesCard';
import { SeriesForm } from '../components/series/SeriesForm';
import { fetchVideoFeed } from '../lib/api';
import { ALL_CATEGORIES, filterSeries } from '../lib/series/filter-series';
import {
  groupVideosIntoSeries,
  type AdminSeriesSummary,
} from '../lib/series/group-videos';

type FormState =
  { mode: 'create' } | { mode: 'edit'; series: AdminSeriesSummary } | null;

/**
 * Series management (11C-A4).
 *
 * The list is a client-side grouping of the real, published-only
 * `GET /videos/feed` response (there is no series entity or series-list
 * endpoint on the backend — see `DECISIONS.md`). Search and category
 * filtering are purely client-side over that grouped list; there is no
 * backend search endpoint. Create/edit is CONTRACT-ONLY: the backend has no
 * series-CRUD endpoint, so the form is badged and never fabricates a
 * successful save (see `SeriesForm`).
 */
export default function SeriesPage() {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['admin', 'videos', 'feed'],
    queryFn: fetchVideoFeed,
  });

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [formState, setFormState] = useState<FormState>(null);

  const allSeries = useMemo(
    () => (data ? groupVideosIntoSeries(data) : []),
    [data],
  );
  const categories = useMemo(
    () =>
      Array.from(new Set(data?.map((video) => video.category) ?? [])).sort(),
    [data],
  );
  const visibleSeries = useMemo(
    () => filterSeries(allSeries, query, category),
    [allSeries, query, category],
  );

  if (isPending) {
    return <PageLoading label="Loading series" />;
  }

  if (isError) {
    return (
      <PageError
        title="Could not load series"
        detail="The video feed request failed. Check your connection and try again."
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-text">Series</h1>
        <p className="max-w-2xl text-sm text-text-secondary">
          Series are grouped client-side from the published video feed (
          <code className="text-text">GET /videos/feed</code>). Episode counts
          and status below reflect published episodes only — draft, unpublished,
          or failed media are not visible here.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="flex flex-col gap-1.5 text-sm text-text sm:w-64">
            <span className="sr-only">Search series</span>
            <input
              type="search"
              placeholder="Search by title or ID"
              aria-label="Search series"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="rounded-md border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm text-text">
            <span className="sr-only">Filter by category</span>
            <select
              aria-label="Filter by category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="rounded-md border border-border bg-surface px-3 py-2 text-text focus:border-primary focus:outline-none"
            >
              <option value={ALL_CATEGORIES}>All categories</option>
              {categories.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={() => setFormState({ mode: 'create' })}
          className="self-start rounded-md bg-primary px-4 py-2 text-sm font-semibold text-text transition-colors hover:bg-primary-hover sm:self-auto"
        >
          New series
        </button>
      </div>

      {formState ? (
        <SeriesForm
          mode={formState.mode}
          series={formState.mode === 'edit' ? formState.series : undefined}
          onClose={() => setFormState(null)}
        />
      ) : null}

      {visibleSeries.length === 0 ? (
        <p className="text-sm text-text-secondary">
          {allSeries.length === 0
            ? 'No published videos were returned by the feed.'
            : 'No series match your search/filter.'}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleSeries.map((series) => (
            <SeriesCard
              key={series.id}
              series={series}
              onEdit={(selected) =>
                setFormState({ mode: 'edit', series: selected })
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
