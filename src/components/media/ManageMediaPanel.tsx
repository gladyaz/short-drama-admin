import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  ApiError,
  fetchAdminMedia,
  publishMedia,
  unpublishMedia,
} from '../../lib/api';
import { ADMIN_ROLE, can } from '../../lib/auth/capabilities';
import {
  availableRealTransition,
  type RealMediaTransition,
} from '../../lib/media/lifecycle-transitions';
import { PageError } from '../PageError';
import { PageLoading } from '../PageLoading';
import { Button } from '../ui/Button';
import { FormActionBar } from '../ui/FormActionBar';
import { LifecycleBadge } from './LifecycleBadge';

interface ManageMediaPanelProps {
  /** Called after a successful publish/unpublish so the caller can invalidate the episode feed query. */
  onMediaChanged?: () => void;
  /**
   * The current session's `GET /admin/whoami` role (11C-R5), used to gate the
   * Publish/Unpublish transition button behind `can(...)`. Optional and
   * defaults to `"admin"` so every existing render of this panel (which
   * never passed a role before this slice) keeps the button visible,
   * unchanged. The real caller (`MediaPage`) always passes the real
   * `useAuth().role` — omitting it is a test-only convenience.
   */
  role?: string | null;
}

function formatDetailValue(value: string | number | null): string {
  if (value === null) {
    return '—';
  }
  return String(value);
}

/**
 * "Manage media by ID" — REAL (11C-A5).
 *
 * The real `GET /admin/media` inventory list (11F-6) already surfaces every
 * lifecycle state on the Episodes/Media page above, so this panel is now a
 * convenience: a direct by-id lookup/detail view for when an operator
 * already has a specific id in hand (e.g. one just returned from creating a
 * draft) and wants to jump straight to it instead of filtering the list.
 * Looks the record up via the real `GET /admin/media/:id`, then offers
 * whichever of the two real transition routes
 * (`POST /admin/media/:id/publish` or `.../unpublish`) is valid for that
 * record's current lifecycle state, per
 * `src/lib/media/lifecycle-transitions.ts`.
 */
export function ManageMediaPanel({
  onMediaChanged,
  role = ADMIN_ROLE,
}: ManageMediaPanelProps) {
  const queryClient = useQueryClient();
  const [idInput, setIdInput] = useState('');
  const [lookupId, setLookupId] = useState<string | null>(null);

  const queryKey = ['admin', 'media', lookupId] as const;

  const {
    data: media,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: () => fetchAdminMedia(lookupId as string),
    enabled: lookupId !== null,
    retry: false,
  });

  const transitionMutation = useMutation({
    mutationFn: (transition: RealMediaTransition) => {
      const id = lookupId as string;
      return transition === 'publish' ? publishMedia(id) : unpublishMedia(id);
    },
    // The real transition routes return the updated `AdminMediaDto` in their
    // response, so the cache is updated directly from that response instead
    // of issuing a redundant follow-up `GET /admin/media/:id` — this also
    // means the displayed lifecycle state can never regress to a stale value
    // between the transition response and a subsequent lookup.
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
      onMediaChanged?.();
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    transitionMutation.reset();
    const trimmed = idInput.trim();
    if (trimmed.length === 0) {
      return;
    }
    setLookupId(trimmed);
  }

  const rawTransition = media
    ? availableRealTransition(media.lifecycleState)
    : null;
  const transitionAction =
    rawTransition === 'publish'
      ? 'media:publish'
      : rawTransition === 'unpublish'
        ? 'media:unpublish'
        : null;
  // Hidden entirely, not just disabled, when the current role lacks the
  // relevant publish/unpublish capability (11C-R5).
  const transition =
    transitionAction && can(transitionAction, role) ? rawTransition : null;
  const errorDetail =
    error instanceof ApiError
      ? error.message
      : 'The lookup request failed. Check the id and try again.';

  return (
    <section
      aria-labelledby="manage-media-heading"
      className="rounded-lg border border-border bg-surface p-4"
    >
      <h2
        id="manage-media-heading"
        className="text-base font-semibold text-text"
      >
        Manage media by ID
      </h2>
      <p className="mt-1 mb-4 max-w-2xl text-sm text-text-secondary">
        The inventory table above already lists every lifecycle state — this is
        a direct by-id lookup for when you already have a specific media id
        (e.g. the id returned when a draft is created). Enter one below to look
        it up and, if applicable, publish or unpublish it.
      </p>

      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 sm:flex-row sm:items-center"
      >
        <label htmlFor="media-id-input" className="sr-only">
          Media ID
        </label>
        <input
          id="media-id-input"
          value={idInput}
          onChange={(event) => setIdInput(event.target.value)}
          placeholder="media-…"
          className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none sm:w-72"
        />
        <Button type="submit" variant="secondary">
          Look up
        </Button>
      </form>

      <div className="mt-4">
        {lookupId && isFetching ? (
          <PageLoading label="Looking up media" />
        ) : null}

        {lookupId && isError && !isFetching ? (
          <PageError
            title="Could not find media"
            detail={errorDetail}
            onRetry={() => void refetch()}
          />
        ) : null}

        {media && !isFetching ? (
          <div className="flex flex-col gap-4">
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-text-muted">ID</dt>
                <dd className="text-text">{media.id}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Series ID</dt>
                <dd className="text-text">{media.seriesId}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Title</dt>
                <dd className="text-text">{media.title}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Episode number</dt>
                <dd className="text-text">{media.episodeNumber}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Lifecycle state</dt>
                <dd>
                  <LifecycleBadge state={media.lifecycleState} />
                </dd>
              </div>
              <div>
                <dt className="text-text-muted">Category</dt>
                <dd className="text-text">{media.category}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Object storage key</dt>
                <dd className="break-all text-text">
                  {formatDetailValue(media.objectStorageKey)}
                </dd>
              </div>
              <div>
                <dt className="text-text-muted">Object storage variant</dt>
                <dd className="text-text">
                  {formatDetailValue(media.objectStorageVariant)}
                </dd>
              </div>
              <div>
                <dt className="text-text-muted">Cover image key</dt>
                <dd className="break-all text-text">
                  {formatDetailValue(media.coverImageKey)}
                </dd>
              </div>
              <div>
                <dt className="text-text-muted">Thumbnail image key</dt>
                <dd className="break-all text-text">
                  {formatDetailValue(media.thumbnailImageKey)}
                </dd>
              </div>
              <div>
                <dt className="text-text-muted">Duration (seconds)</dt>
                <dd className="text-text">
                  {formatDetailValue(media.durationSeconds)}
                </dd>
              </div>
              <div>
                <dt className="text-text-muted">Dimensions</dt>
                <dd className="text-text">
                  {media.width !== null && media.height !== null
                    ? `${media.width}×${media.height}`
                    : '—'}
                </dd>
              </div>
            </dl>

            {transitionMutation.isError ? (
              <p role="alert" className="text-sm text-error">
                {transitionMutation.error instanceof ApiError
                  ? transitionMutation.error.message
                  : 'The transition request failed.'}
              </p>
            ) : null}

            {transition ? (
              <FormActionBar>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => transitionMutation.mutate(transition)}
                  disabled={transitionMutation.isPending}
                >
                  {transitionMutation.isPending
                    ? 'Working…'
                    : transition === 'publish'
                      ? 'Publish'
                      : 'Unpublish'}
                </Button>
              </FormActionBar>
            ) : (
              <p className="text-sm text-text-secondary">
                No real transition is available from{' '}
                <span className="font-medium text-text">
                  {media.lifecycleState}
                </span>{' '}
                through this dashboard.
              </p>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
