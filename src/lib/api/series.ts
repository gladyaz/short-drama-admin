import { apiFetch } from './client';
import type { SeriesDto } from './types';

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
  coverImageKey?: string;
  sortOrder?: number;
}

/** `GET /admin/series` — excludes archived rows unless `includeArchived: true`. */
export function fetchSeriesList(
  params: ListSeriesParams = {},
): Promise<SeriesDto[]> {
  const query = params.includeArchived ? '?includeArchived=true' : '';
  return apiFetch<SeriesDto[]>(`/admin/series${query}`);
}

/** `GET /admin/series/:id` — 404 `SERIES_NOT_FOUND` for an unknown id. */
export function fetchSeriesById(id: string): Promise<SeriesDto> {
  return apiFetch<SeriesDto>(`/admin/series/${encodeURIComponent(id)}`);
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
