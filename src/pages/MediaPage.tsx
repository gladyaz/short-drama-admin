import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ContractOnlyBadge } from '../components/ContractOnlyBadge';
import { EpisodeList } from '../components/media/EpisodeList';
import { EpisodeMetadataForm } from '../components/media/EpisodeMetadataForm';
import { EpisodeUploadForm } from '../components/media/EpisodeUploadForm';
import { ManageMediaPanel } from '../components/media/ManageMediaPanel';
import { PageError } from '../components/PageError';
import { PageLoading } from '../components/PageLoading';
import {
  fetchVideoFeed,
  unpublishMedia,
  type VideoResponseDto,
} from '../lib/api';
import { ALL_CATEGORIES, filterEpisodes } from '../lib/media/filter-episodes';

const FEED_QUERY_KEY = ['admin', 'videos', 'feed'];

const UNPUBLISH_LIMITATION_DETAIL =
  'There is no GET /admin/media list endpoint. Once an episode is unpublished it leaves GET /videos/feed and disappears from this list — use "Manage media by ID" below (with its id) to publish it again.';

/**
 * Episode / media management (11C-A5).
 *
 * REAL surfaces:
 *   - The episode list below is sourced from the real, published-only
 *     `GET /videos/feed` (there is no admin media-list endpoint — see
 *     `DECISIONS.md`). Search/category filtering is client-side only.
 *   - "Unpublish" on a listed episode calls the real
 *     `POST /admin/media/:id/unpublish` and invalidates the feed query on
 *     success — because the feed is published-only, the episode then leaves
 *     this list (badged above the list).
 *   - "Manage media by ID" (`ManageMediaPanel`) looks up any record by id via
 *     the real `GET /admin/media/:id` and offers the state-appropriate real
 *     `publish`/`unpublish` transition — the only way to reach a
 *     draft/ready/unpublished/failed record, or to re-publish one that was
 *     just unpublished above.
 *
 * CONTRACT-ONLY (badged, no network call, never fabricates success):
 *   - "Edit metadata" opens `EpisodeMetadataForm` — no metadata `PATCH`
 *     endpoint exists.
 *   - The Free/Premium column is derived from `episodeNumber` only
 *     (`src/lib/media/free-tier.ts`); there is no per-episode override.
 *   - "New episode" opens `EpisodeUploadForm`, showing the fields a real
 *     upload would collect; file selection, the real `POST /admin/media`
 *     call, and the mock upload adapter land in 11C-A6.
 */
export default function MediaPage() {
  const queryClient = useQueryClient();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: FEED_QUERY_KEY,
    queryFn: fetchVideoFeed,
  });

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [metadataTarget, setMetadataTarget] = useState<VideoResponseDto | null>(
    null,
  );
  const [showUploadForm, setShowUploadForm] = useState(false);

  const unpublishMutation = useMutation({
    mutationFn: (episode: VideoResponseDto) => unpublishMedia(episode.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: FEED_QUERY_KEY });
    },
  });

  const categories = useMemo(
    () =>
      Array.from(
        new Set(data?.map((episode) => episode.category) ?? []),
      ).sort(),
    [data],
  );
  const visibleEpisodes = useMemo(
    () => filterEpisodes(data ?? [], query, category),
    [data, query, category],
  );

  if (isPending) {
    return <PageLoading label="Loading episodes" />;
  }

  if (isError) {
    return (
      <PageError
        title="Could not load episodes"
        detail="The video feed request failed. Check your connection and try again."
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-text">Episodes / Media</h1>
        <p className="max-w-2xl text-sm text-text-secondary">
          Episodes are listed from the published video feed (
          <code className="text-text">GET /videos/feed</code>); draft, ready,
          unpublished, or failed media never appear here. Free/Premium is
          derived from the episode number, not stored per-episode.
        </p>
        <div>
          <ContractOnlyBadge
            label="Unpublish removes it from this list"
            detail={UNPUBLISH_LIMITATION_DETAIL}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="flex flex-col gap-1.5 text-sm text-text sm:w-64">
            <span className="sr-only">Search episodes</span>
            <input
              type="search"
              placeholder="Search by title or ID"
              aria-label="Search episodes"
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
          onClick={() => setShowUploadForm(true)}
          className="self-start rounded-md bg-primary px-4 py-2 text-sm font-semibold text-text transition-colors hover:bg-primary-hover sm:self-auto"
        >
          New episode
        </button>
      </div>

      {showUploadForm ? (
        <EpisodeUploadForm onClose={() => setShowUploadForm(false)} />
      ) : null}

      {metadataTarget ? (
        <EpisodeMetadataForm
          episode={metadataTarget}
          onClose={() => setMetadataTarget(null)}
        />
      ) : null}

      {visibleEpisodes.length === 0 ? (
        <p className="text-sm text-text-secondary">
          {data && data.length === 0
            ? 'No published videos were returned by the feed.'
            : 'No episodes match your search/filter.'}
        </p>
      ) : (
        <EpisodeList
          episodes={visibleEpisodes}
          unpublishingId={
            unpublishMutation.isPending
              ? (unpublishMutation.variables?.id ?? null)
              : null
          }
          onUnpublish={(episode) => unpublishMutation.mutate(episode)}
          onEditMetadata={(episode) => setMetadataTarget(episode)}
        />
      )}

      {unpublishMutation.isError ? (
        <p role="alert" className="text-sm text-error">
          Unpublish failed. Try again.
        </p>
      ) : null}

      <ManageMediaPanel
        onMediaChanged={() =>
          void queryClient.invalidateQueries({ queryKey: FEED_QUERY_KEY })
        }
      />
    </div>
  );
}
