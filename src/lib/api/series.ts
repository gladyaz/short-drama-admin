import { apiFetch } from './client';
import type {
  CreateSeriesCoverUploadResponseDto,
  SeriesDto,
  SeriesWithCoverDto,
} from './types';

/**
 * Admin series CRUD — REAL as of Slice #4 (work unit 11F-6), against the
 * frozen contract in `short-drama-backend/docs/admin-api-contract.md`
 * (`@Controller('admin/series')`, `src/series/series.controller.ts`). A
 * lightweight, additive `Series` metadata table — not an extension of
 * `Video`; creating/editing/archiving/deleting a series never touches any
 * `Video` row (the guarded hard delete below is the one exception, and even
 * that only performs a read-only count before refusing).
 */

export interface ListSeriesParams {
  /** Defaults to excluding archived rows, matching the backend's own default. */
  includeArchived?: boolean;
}

export interface CreateSeriesInput {
  id: string;
  title: string;
  coverImageKey?: string;
  sortOrder?: number;
}

export interface UpdateSeriesInput {
  title?: string;
  /**
   * Three distinct states, matching `UpdateSeriesDto` exactly (backend
   * `3190d93`):
   *   - omitted (`undefined`) — the cover is left unchanged;
   *   - `null` — EXPLICITLY clears the saved poster (this is how Remove
   *     Poster is expressed; there is no dedicated `DELETE .../cover` route);
   *   - a non-empty string — sets the raw object key directly. Normal
   *     operation never does this: a poster is set through the verified
   *     `POST .../cover` + `.../cover/complete` flow below, so that the key is
   *     one the backend itself minted and independently HEAD-verified.
   */
  coverImageKey?: string | null;
  sortOrder?: number;
}

/**
 * `GET /admin/series` — excludes archived rows unless `includeArchived: true`.
 * Returns `SeriesWithCoverDto`: each row carries a freshly signed `coverUrl`
 * (or `null`), so this is one of the read paths that must be refetched after
 * any cover mutation.
 */
export function fetchSeriesList(
  params: ListSeriesParams = {},
): Promise<SeriesWithCoverDto[]> {
  const query = params.includeArchived ? '?includeArchived=true' : '';
  return apiFetch<SeriesWithCoverDto[]>(`/admin/series${query}`);
}

/** `GET /admin/series/:id` — 404 `SERIES_NOT_FOUND` for an unknown id. */
export function fetchSeriesById(id: string): Promise<SeriesWithCoverDto> {
  return apiFetch<SeriesWithCoverDto>(
    `/admin/series/${encodeURIComponent(id)}`,
  );
}

/** `POST /admin/series` — 409 `SERIES_ALREADY_EXISTS` for a duplicate `id`. */
export function createSeries(input: CreateSeriesInput): Promise<SeriesDto> {
  return apiFetch<SeriesDto>('/admin/series', {
    method: 'POST',
    json: input,
  });
}

/**
 * `PATCH /admin/series/:id` — a partial update of `title`/`coverImageKey`/
 * `sortOrder`. `id` itself is immutable and never sent. An empty body would
 * 400 (`EMPTY_SERIES_UPDATE`), but callers here always include `title`
 * (required, pre-filled from the existing row), so that can never happen
 * from this UI.
 */
export function updateSeries(
  id: string,
  input: UpdateSeriesInput,
): Promise<SeriesDto> {
  return apiFetch<SeriesDto>(`/admin/series/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    json: input,
  });
}

/**
 * Body of `POST /admin/series/:id/cover` (`CreateSeriesCoverUploadDto`). Both
 * fields are REQUIRED and both are re-validated by the backend. Notably there
 * is NO `key` field: the object key is entirely server-generated, and a `key`
 * in this body would be rejected outright by the global validation whitelist.
 */
export interface CreateSeriesCoverUploadInput {
  /** Must be one of the backend's closed allow-list — see `POSTER_ACCEPTED_MIME_TYPES`. */
  contentType: string;
  /** The byte length about to be PUT. Backend bound: `1..10485760`. */
  sizeBytes: number;
}

/**
 * `POST /admin/series/:id/cover` — presign-init. Verifies the series exists,
 * validates the declared MIME/size, mints the authoritative object key, and
 * returns a short-lived presigned PUT target.
 *
 * Deliberately does NOT persist `Series.coverImageKey`: nothing is confirmed
 * uploaded yet, so the previously saved poster stays authoritative until
 * {@link completeSeriesCoverUpload} succeeds. It does record the key as the
 * series' `pendingCoverImageKey` server-side (never exposed on any DTO), which
 * is what lets `complete` reject a superseded key.
 *
 * Errors: `404 SERIES_NOT_FOUND`; `400` for a disallowed `contentType` or an
 * out-of-range `sizeBytes`; `429` (rate-limited to 60/min, shared with
 * `POST /admin/media`).
 */
export function createSeriesCoverUpload(
  id: string,
  input: CreateSeriesCoverUploadInput,
): Promise<CreateSeriesCoverUploadResponseDto> {
  return apiFetch<CreateSeriesCoverUploadResponseDto>(
    `/admin/series/${encodeURIComponent(id)}/cover`,
    { method: 'POST', json: input },
  );
}

/** Body of `POST /admin/series/:id/cover/complete` (`CompleteSeriesCoverUploadDto`). */
export interface CompleteSeriesCoverUploadInput {
  /** The EXACT key the preceding presign-init returned — never re-derived here. */
  key: string;
}

/**
 * `POST /admin/series/:id/cover/complete` — the only call that actually saves a
 * poster. The backend re-verifies the real R2 object by `HEAD` (existence, its
 * actual reported content type, its actual size) and that the key is still the
 * current pending intent, and only then writes `Series.coverImageKey`.
 *
 * Returns `200 SeriesWithCoverDto` with a freshly signed `coverUrl` — so a
 * successful call yields the authoritative poster directly, with no extra
 * fetch needed (callers should still invalidate list/detail queries).
 *
 * On EVERY failure below the saved poster is left completely untouched:
 *   - `404 SERIES_NOT_FOUND`;
 *   - `400 SERIES_COVER_KEY_INVALID` — malformed, or belongs to another series;
 *   - `409 SERIES_COVER_KEY_SUPERSEDED` — a real key for this series, but a
 *     newer upload intent (or an intervening clear) has replaced it. MUST NOT
 *     be auto-retried with the same key: the whole point is that the newer
 *     selection wins;
 *   - `400 MEDIA_FILE_NOT_FOUND` — no object at that key;
 *   - `409 SERIES_COVER_CONTENT_TYPE_NOT_ALLOWED` / `409
 *     SERIES_COVER_SIZE_OUT_OF_BOUND` — the real object failed verification.
 *
 * Idempotent: re-completing the already-live key is a no-op success.
 */
export function completeSeriesCoverUpload(
  id: string,
  input: CompleteSeriesCoverUploadInput,
): Promise<SeriesWithCoverDto> {
  return apiFetch<SeriesWithCoverDto>(
    `/admin/series/${encodeURIComponent(id)}/cover/complete`,
    { method: 'POST', json: input },
  );
}

/**
 * `POST /admin/series/:id/archive` — the safe (soft) "delete". Idempotent on
 * the backend; calling it twice is harmless.
 */
export function archiveSeries(id: string): Promise<SeriesDto> {
  return apiFetch<SeriesDto>(
    `/admin/series/${encodeURIComponent(id)}/archive`,
    { method: 'POST' },
  );
}

/** `POST /admin/series/:id/unarchive` — reverses `archiveSeries`. */
export function unarchiveSeries(id: string): Promise<SeriesDto> {
  return apiFetch<SeriesDto>(
    `/admin/series/${encodeURIComponent(id)}/unarchive`,
    { method: 'POST' },
  );
}

/**
 * `DELETE /admin/series/:id` — the guarded HARD delete. Refused with
 * `409 SERIES_HAS_PUBLISHED_EPISODES` when the series still has at least one
 * published episode; callers must surface that cleanly (see `SeriesPage`)
 * rather than treating it as a generic failure. Responds `204 No Content` on
 * success — `apiFetch` resolves `undefined` for a 204.
 */
export function deleteSeries(id: string): Promise<void> {
  return apiFetch<void>(`/admin/series/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
