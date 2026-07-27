import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EpisodeList } from '../components/media/EpisodeList';
import { EpisodeMetadataForm } from '../components/media/EpisodeMetadataForm';
import { EpisodeUploadForm } from '../components/media/EpisodeUploadForm';
import { ManageMediaPanel } from '../components/media/ManageMediaPanel';
import { MediaFiltersBar } from '../components/media/MediaFiltersBar';
import { PageError } from '../components/PageError';
import { PageLoading } from '../components/PageLoading';
import { useAuth } from '../context/AuthContext';
import {
  ApiError,
  fetchAdminMediaList,
  publishMedia,
  unpublishMedia,
  updateAccessTier,
  type AdminMediaDto,
} from '../lib/api';
import { can } from '../lib/auth/capabilities';
import type { RealMediaTransition } from '../lib/media/lifecycle-transitions';
import {
  EMPTY_MEDIA_FILTERS,
  type MediaFiltersState,
} from '../lib/media/media-filters';

const MEDIA_LIST_QUERY_KEY = ['admin', 'media', 'list'] as const;
const PAGE_SIZE = 20;

interface TransitionVariables {
  episode: AdminMediaDto;
  transition: RealMediaTransition;
}

interface TierVariables {
  episode: AdminMediaDto;
  tier: 'free' | 'premium' | null;
}

/**
 * Episode / media management — REAL as of Slice #4 (work unit 11F-6).
 *
 * REAL surfaces:
 *   - The inventory table is sourced from the real
 *     `GET /admin/media` (ALL lifecycle states — draft/ready/published/
 *     unpublished/failed — unlike the old published-only
 *     `GET /videos/feed`), with real `search`/`status`/`tier`/`category`/
 *     `seriesId` filters and pagination.
 *   - Publish/Unpublish call the real
 *     `POST /admin/media/:id/publish|unpublish`.
 *   - "Edit metadata" opens `EpisodeMetadataForm`, which saves via the real
 *     `PATCH /admin/media/:id`.
 *   - The Tier column's control writes the real
 *     `PATCH /admin/media/:id/access-tier`.
 *   - "Manage media by ID" (`ManageMediaPanel`) remains a real, exact-id
 *     lookup/transition tool, unchanged.
 *
 * STILL MOCKED (unchanged by this slice):
 *   - "New episode" (`EpisodeUploadForm`): `POST /admin/media` (draft-create)
 *     is real; the byte transfer to the presigned URL it returns is always
 *     the `MockUploadAdapter` — see that component's own doc.
 */
export default function MediaPage() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const { role } = useAuth();

  const [filters, setFilters] = useState<MediaFiltersState>(() => ({
    ...EMPTY_MEDIA_FILTERS,
    seriesId: searchParams.get('seriesId') ?? '',
  }));
  const [page, setPage] = useState(1);
  const [metadataTarget, setMetadataTarget] = useState<AdminMediaDto | null>(
    null,
  );
  const [showUploadForm, setShowUploadForm] = useState(false);

  function handleFiltersChange(next: MediaFiltersState): void {
    setFilters(next);
    setPage(1);
  }

  function invalidateList(): void {
    void queryClient.invalidateQueries({ queryKey: MEDIA_LIST_QUERY_KEY });
  }

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: [...MEDIA_LIST_QUERY_KEY, filters, page],
    queryFn: () =>
      fetchAdminMediaList({
        search: filters.search,
        status: filters.status || undefined,
        tier: filters.tier || undefined,
        category: filters.category || undefined,
        seriesId: filters.seriesId || undefined,
        page,
        pageSize: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });

  const transitionMutation = useMutation({
    mutationFn: ({ episode, transition }: TransitionVariables) =>
      transition === 'publish'
        ? publishMedia(episode.id)
        : unpublishMedia(episode.id),
    onSuccess: invalidateList,
  });

  const tierMutation = useMutation({
    mutationFn: ({ episode, tier }: TierVariables) =>
      updateAccessTier(episode.id, tier),
    onSuccess: invalidateList,
  });

  if (isPending) {
    return <PageLoading label="Loading episodes" />;
  }

  if (isError) {
    return (
      <PageError
        title="Could not load episodes"
        detail="The admin media request failed. Check your connection and try again."
        onRetry={() => void refetch()}
      />
    );
  }

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-text">Episodes / Media</h1>
        <p className="max-w-2xl text-sm text-text-secondary">
          Episodes are listed from the real{' '}
          <code className="text-text">GET /admin/media</code>, across every
          lifecycle state (draft, ready, published, unpublished, failed) — not
          just published ones.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <MediaFiltersBar filters={filters} onChange={handleFiltersChange} />

        {can('media:upload', role) ? (
          <button
            type="button"
            onClick={() => setShowUploadForm(true)}
            className="self-start rounded-md bg-primary px-4 py-2 text-sm font-semibold text-text transition-colors hover:bg-primary-hover sm:self-auto"
          >
            New episode
          </button>
        ) : null}
      </div>

      {showUploadForm ? (
        <EpisodeUploadForm
          onClose={() => {
            setShowUploadForm(false);
            invalidateList();
          }}
          role={role}
        />
      ) : null}

      {metadataTarget ? (
        <EpisodeMetadataForm
          episode={metadataTarget}
          onClose={() => setMetadataTarget(null)}
          onSaved={() => {
            setMetadataTarget(null);
            invalidateList();
          }}
        />
      ) : null}

      {data.items.length === 0 ? (
        <p className="text-sm text-text-secondary">
          No episodes match the current filters.
        </p>
      ) : (
        <EpisodeList
          episodes={data.items}
          role={role}
          pendingTransitionId={
            transitionMutation.isPending
              ? (transitionMutation.variables?.episode.id ?? null)
              : null
          }
          onTransition={(episode, transition) =>
            transitionMutation.mutate({ episode, transition })
          }
          onEditMetadata={(episode) => setMetadataTarget(episode)}
          pendingTierId={
            tierMutation.isPending
              ? (tierMutation.variables?.episode.id ?? null)
              : null
          }
          onTierChange={(episode, tier) =>
            tierMutation.mutate({ episode, tier })
          }
        />
      )}

      <div className="flex items-center justify-between text-sm text-text-secondary">
        <span>
          Page {data.page} of {totalPages} ({data.total} total)
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={data.page <= 1}
            className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => setPage((current) => current + 1)}
            disabled={data.page >= totalPages}
            className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
          >
            Next
          </button>
        </div>
      </div>

      {transitionMutation.isError ? (
        <p role="alert" className="text-sm text-error">
          {transitionMutation.error instanceof ApiError
            ? transitionMutation.error.message
            : 'Publish/unpublish failed. Try again.'}
        </p>
      ) : null}
      {tierMutation.isError ? (
        <p role="alert" className="text-sm text-error">
          {tierMutation.error instanceof ApiError
            ? tierMutation.error.message
            : 'Could not update the access tier. Try again.'}
        </p>
      ) : null}

      <ManageMediaPanel onMediaChanged={invalidateList} role={role} />
    </div>
  );
}
