import { apiFetch } from './client';
import type {
  AdminMediaDto,
  AdminMediaListResponseDto,
  MediaLifecycleState,
} from './types';

/**
 * Real, admin-guarded media routes. `GET /admin/media` (the inventory list,
 * work unit 11E-1/11F-2) is the real replacement for the old "group the
 * public feed client-side" approach (11C-A4/A5) — it returns rows across ALL
 * five lifecycle states, unlike the published-only public feed. All routes
 * below require the bearer access token already attached by `apiFetch`, and
 * — like every backend route this repo calls — the JSON request/response
 * bodies are never logged.
 */

const HTTP_POST = 'POST';
const HTTP_PATCH = 'PATCH';

export function fetchAdminMedia(id: string): Promise<AdminMediaDto> {
  return apiFetch<AdminMediaDto>(`/admin/media/${encodeURIComponent(id)}`);
}

export interface AdminMediaListFilters {
  status?: MediaLifecycleState;
  seriesId?: string;
  /**
   * Case-insensitive substring match against title/caption/channelName. A
   * cleared/blank search box must send no `search` param at all — trimmed to
   * empty is treated the same as "not set" (see `buildAdminMediaListQuery`).
   */
  search?: string;
  tier?: 'free' | 'premium';
  /** Exact match, not a substring. */
  category?: string;
  page?: number;
  pageSize?: number;
}

/**
 * Builds the `GET /admin/media` query string, omitting every filter that is
 * unset or blank — in particular, a trimmed-empty `search` is never sent
 * (matching the contract: "empty/whitespace-only is treated as absent", and
 * avoiding sending a param the backend would treat identically to omitting
 * it).
 */
function buildAdminMediaListQuery(filters: AdminMediaListFilters): string {
  const params = new URLSearchParams();

  if (filters.status) {
    params.set('status', filters.status);
  }
  const seriesId = filters.seriesId?.trim();
  if (seriesId) {
    params.set('seriesId', seriesId);
  }
  const search = filters.search?.trim();
  if (search) {
    params.set('search', search);
  }
  if (filters.tier) {
    params.set('tier', filters.tier);
  }
  const category = filters.category?.trim();
  if (category) {
    params.set('category', category);
  }
  if (filters.page !== undefined) {
    params.set('page', String(filters.page));
  }
  if (filters.pageSize !== undefined) {
    params.set('pageSize', String(filters.pageSize));
  }

  const query = params.toString();
  return query ? `?${query}` : '';
}

/**
 * `GET /admin/media` — the admin inventory list, across ALL lifecycle
 * states. Replaces the old published-only `GET /videos/feed` grouping as the
 * Media/Episode page's data source (work unit 11F-6).
 */
export function fetchAdminMediaList(
  filters: AdminMediaListFilters = {},
): Promise<AdminMediaListResponseDto> {
  return apiFetch<AdminMediaListResponseDto>(
    `/admin/media${buildAdminMediaListQuery(filters)}`,
  );
}

/**
 * `POST /admin/media/:id/complete-upload` (work unit 11L-A2) — verifies the
 * real, uploaded object against the `sizeBytes`/`contentType` declared at
 * `POST /admin/media` (via a server-side `HeadObject`) and, only if both
 * match, transitions `draft -> ready`. No request body is needed (every
 * field on the backend's `CompleteMediaUploadDto` is optional refinement
 * metadata this client never sends), matching how `publishMedia`/
 * `unpublishMedia` below already call their body-less routes. On a
 * mismatch the backend returns a `409` (`UPLOAD_SIZE_MISMATCH` /
 * `UPLOAD_CONTENT_TYPE_MISMATCH`) or a `400` (`MEDIA_FILE_NOT_FOUND`); the
 * row stays `draft` in every case and this same call is retryable.
 */
export function completeMediaUpload(id: string): Promise<AdminMediaDto> {
  return apiFetch<AdminMediaDto>(
    `/admin/media/${encodeURIComponent(id)}/complete-upload`,
    { method: HTTP_POST },
  );
}

/** `POST /admin/media/:id/publish` — valid from `ready` or `unpublished`. */
export function publishMedia(id: string): Promise<AdminMediaDto> {
  return apiFetch<AdminMediaDto>(
    `/admin/media/${encodeURIComponent(id)}/publish`,
    { method: HTTP_POST },
  );
}

/** `POST /admin/media/:id/unpublish` — valid from `published`. */
export function unpublishMedia(id: string): Promise<AdminMediaDto> {
  return apiFetch<AdminMediaDto>(
    `/admin/media/${encodeURIComponent(id)}/unpublish`,
    { method: HTTP_POST },
  );
}

/**
 * `PATCH /admin/media/:id/access-tier` — sets (`"free"`/`"premium"`) or
 * clears (`null`) the per-episode access-tier override (work unit
 * 11E-3/11F-4). `tier` is required by the backend DTO even when clearing —
 * there is no "omit to no-op" for this route, unlike the metadata PATCH.
 */
export function updateAccessTier(
  id: string,
  tier: 'free' | 'premium' | null,
): Promise<AdminMediaDto> {
  return apiFetch<AdminMediaDto>(
    `/admin/media/${encodeURIComponent(id)}/access-tier`,
    { method: HTTP_PATCH, json: { tier } },
  );
}
