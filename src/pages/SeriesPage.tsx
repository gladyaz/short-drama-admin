import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { PageError } from '../components/PageError';
import { PageLoading } from '../components/PageLoading';
import { SeriesCard } from '../components/series/SeriesCard';
import { SeriesFiltersBar } from '../components/series/SeriesFiltersBar';
import { SeriesForm } from '../components/series/SeriesForm';
import { useAuth } from '../context/AuthContext';
import {
  ApiError,
  archiveSeries,
  deleteSeries,
  fetchSeriesList,
  unarchiveSeries,
  type SeriesWithCoverDto,
} from '../lib/api';
import { can } from '../lib/auth/capabilities';
import { filterSeries } from '../lib/series/filter-series';

const SERIES_LIST_QUERY_KEY = ['admin', 'series', 'list'] as const;

type FormState =
  { mode: 'create' } | { mode: 'edit'; series: SeriesWithCoverDto } | null;

interface DeleteError {
  seriesId: string;
  message: string;
}

/**
 * Series management — REAL as of Slice #4 (work unit 11F-6), against the
 * admin-guarded `GET/POST/PATCH /admin/series` and the archive/unarchive/
 * delete routes (`src/lib/api/series.ts`). Episode counts/lists per series
 * live on the Media/Episode page (`GET /admin/media?seriesId=...`) — each
 * card's "View episodes" link deep-links there.
 */
export default function SeriesPage() {
  const queryClient = useQueryClient();
  const { role } = useAuth();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [formState, setFormState] = useState<FormState>(null);
  const [deleteError, setDeleteError] = useState<DeleteError | null>(null);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: [...SERIES_LIST_QUERY_KEY, includeArchived],
    queryFn: () => fetchSeriesList({ includeArchived }),
  });

  function invalidateList(): void {
    void queryClient.invalidateQueries({ queryKey: SERIES_LIST_QUERY_KEY });
  }

  const archiveMutation = useMutation({
    mutationFn: (series: SeriesWithCoverDto) => archiveSeries(series.id),
    onSuccess: invalidateList,
  });
  const unarchiveMutation = useMutation({
    mutationFn: (series: SeriesWithCoverDto) => unarchiveSeries(series.id),
    onSuccess: invalidateList,
  });
  const deleteMutation = useMutation({
    mutationFn: (series: SeriesWithCoverDto) => deleteSeries(series.id),
    onSuccess: () => {
      setDeleteError(null);
      invalidateList();
    },
    onError: (error, series) => {
      if (
        error instanceof ApiError &&
        error.code === 'SERIES_HAS_PUBLISHED_EPISODES'
      ) {
        setDeleteError({
          seriesId: series.id,
          message:
            'This series still has published episodes and cannot be deleted. Archive it instead, or unpublish its episodes first.',
        });
      } else {
        setDeleteError({
          seriesId: series.id,
          message:
            error instanceof ApiError
              ? error.message
              : 'Could not delete the series. Try again.',
        });
      }
    },
  });

  const visibleSeries = useMemo(
    () => filterSeries(data ?? [], query),
    [data, query],
  );

  function handleDelete(series: SeriesWithCoverDto): void {
    setDeleteError(null);
    deleteMutation.mutate(series);
  }

  function handleFormSaved(): void {
    setFormState(null);
    invalidateList();
  }

  /**
   * A poster upload/removal is its own immediate backend transaction, so
   * unlike `handleFormSaved` this does NOT close the form — the admin stays in
   * the panel and sees the result. `updated` is the authoritative row the
   * backend just returned, so the open form is re-seeded from it directly
   * while the list refetches in the background.
   */
  function handleCoverChanged(updated: SeriesWithCoverDto): void {
    setFormState((current) =>
      current?.mode === 'edit' && current.series.id === updated.id
        ? { mode: 'edit', series: updated }
        : current,
    );
    invalidateList();
  }

  if (isPending) {
    return <PageLoading label="Loading series" />;
  }

  if (isError) {
    return (
      <PageError
        title="Could not load series"
        detail="The admin series request failed. Check your connection and try again."
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-text">Series</h1>
        <p className="max-w-2xl text-sm text-text-secondary">
          Series metadata comes from the real{' '}
          <code className="text-text">GET /admin/series</code>. Episode
          lists/counts live on the Episodes / Media page — use "View episodes"
          on a card to jump there pre-filtered by series.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SeriesFiltersBar
          query={query}
          onQueryChange={setQuery}
          includeArchived={includeArchived}
          onIncludeArchivedChange={setIncludeArchived}
        />

        {can('series:create', role) ? (
          <button
            type="button"
            onClick={() => setFormState({ mode: 'create' })}
            className="self-start rounded-md bg-primary px-4 py-2 text-sm font-semibold text-text transition-colors hover:bg-primary-hover sm:self-auto"
          >
            New series
          </button>
        ) : null}
      </div>

      {formState ? (
        <SeriesForm
          /*
           * Identity, not just a list-diffing hint. Without a `key`, switching
           * Edit from series A to series B reconciles the SAME fiber, so the
           * form and its poster panel keep A's staged file, blob preview, and
           * form values while `series` silently becomes B — uploading would
           * then write A's image onto B's cover. Keying on the series id
           * remounts with clean state instead. `handleCoverChanged` re-seeds
           * the same id, so a successful upload does not remount the panel
           * out from under the operator.
           */
          key={
            formState.mode === 'edit' ? `edit:${formState.series.id}` : 'create'
          }
          mode={formState.mode}
          series={formState.mode === 'edit' ? formState.series : undefined}
          onClose={() => setFormState(null)}
          onSaved={handleFormSaved}
          onCoverChanged={handleCoverChanged}
        />
      ) : null}

      {visibleSeries.length === 0 ? (
        <p className="text-sm text-text-secondary">
          {(data ?? []).length === 0
            ? 'No series exist yet.'
            : 'No series match your search.'}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleSeries.map((series) => (
            <SeriesCard
              key={series.id}
              series={series}
              role={role}
              onEdit={(selected) =>
                setFormState({ mode: 'edit', series: selected })
              }
              onArchive={(selected) => archiveMutation.mutate(selected)}
              onUnarchive={(selected) => unarchiveMutation.mutate(selected)}
              onDelete={handleDelete}
              isArchiving={
                archiveMutation.isPending &&
                archiveMutation.variables?.id === series.id
              }
              isUnarchiving={
                unarchiveMutation.isPending &&
                unarchiveMutation.variables?.id === series.id
              }
              isDeleting={
                deleteMutation.isPending &&
                deleteMutation.variables?.id === series.id
              }
              deleteErrorMessage={
                deleteError?.seriesId === series.id
                  ? deleteError.message
                  : undefined
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
