import { apiFetch, apiFetchWithStatus } from './client';

/**
 * Bulk content import — typed client for the backend's
 * `@Controller('admin/import-batches')` (Slices 2B-2..2B-4). Shapes mirror
 * `src/bulk-import/bulk-import.types.ts` and the request DTOs exactly.
 *
 * UI-1 (validation stage) uses ONLY these five routes. `prepare-uploads`,
 * `retry`, `progress` and `POST /admin/media/:id/complete-upload` mint
 * presigned URLs or advance real media and belong to the upload slice; they
 * deliberately have no client function here.
 */

const HTTP_CREATED = 201;

export interface ImportBatchDto {
  id: string;
  name: string | null;
  manifestHash: string;
  seriesCount: number;
  episodeCount: number;
  registeredSeries: number;
  registeredEpisodes: number;
  /** Every declared row arrived. NOT upload readiness: rows may be invalid. */
  registrationComplete: boolean;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type RowIssueSeverity = 'warning' | 'error';

/** A backend row issue (`RowIssue`). */
export interface RowIssueDto {
  code: string;
  severity: RowIssueSeverity;
  field?: string;
  message: string;
  context?: Record<string, string | number | boolean | null | number[]>;
}

export type SeriesRowDisposition = 'will_create' | 'existing' | 'invalid';
export type EpisodeRowDisposition =
  'will_create' | 'skipped_exists' | 'invalid';

export interface ImportSeriesRowResultDto {
  id: string;
  rowRef: number;
  seriesId: string;
  disposition: SeriesRowDisposition;
  issues: RowIssueDto[];
}

export interface ImportEpisodeRowResultDto {
  id: string;
  rowRef: number;
  seriesId: string;
  episodeNumber: number;
  disposition: EpisodeRowDisposition;
  issues: RowIssueDto[];
}

export interface RegisterImportSeriesResponseDto {
  registered: number;
  rows: ImportSeriesRowResultDto[];
  batch: ImportBatchDto;
}

export interface RegisterImportEpisodesResponseDto {
  registered: number;
  rows: ImportEpisodeRowResultDto[];
  batch: ImportBatchDto;
}

/** Derived per-row ingestion state (Slice 2B-6); read-only in UI-1. */
export type ImportIngestionState =
  | 'invalid'
  | 'skipped_exists'
  | 'not_prepared'
  | 'awaiting_upload'
  | 'processing'
  | 'ready'
  | 'failed';

export interface ImportSeriesItemDto {
  id: string;
  rowRef: number;
  seriesId: string;
  payload: unknown;
  disposition: SeriesRowDisposition;
  issues: RowIssueDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ImportEpisodeItemDto {
  id: string;
  rowRef: number;
  seriesId: string;
  episodeNumber: number;
  payload: unknown;
  sourceFilename: string;
  sourceSizeBytes: number | null;
  declaredSizeBytes: number | null;
  mediaId: string | null;
  disposition: EpisodeRowDisposition;
  issues: RowIssueDto[];
  ingestionState: ImportIngestionState;
  createdAt: string;
  updatedAt: string;
}

export type ImportBatchItemsResponseDto =
  | {
      kind: 'series';
      items: ImportSeriesItemDto[];
      nextAfterRowRef: number | null;
    }
  | {
      kind: 'episodes';
      items: ImportEpisodeItemDto[];
      nextAfterRowRef: number | null;
    };

export interface CreateImportBatchInput {
  name?: string;
  manifestHash: string;
  seriesCount: number;
  episodeCount: number;
}

/**
 * One series-sheet row. Optional fields are OMITTED when absent — never sent
 * as `null`: the backend's `posterFilename` rule runs whenever
 * `posterSizeBytes !== undefined`, so a `null` would be a 400.
 */
export interface ImportSeriesRowInput {
  rowRef: number;
  seriesId: string;
  title: string;
  sortOrder?: number;
  posterFilename?: string;
  posterSizeBytes?: number;
}

/** One episode-sheet row; optional fields are omitted when absent. */
export interface ImportEpisodeRowInput {
  rowRef: number;
  seriesId: string;
  episodeNumber: number;
  title: string;
  caption: string;
  channelName: string;
  category: string;
  sourceLanguage: string;
  hasEmbeddedIndonesianSubtitle: boolean;
  contentKind?: string;
  sourceFilename: string;
  /** The matched browser file's real size; omitted when no file matched. */
  sourceSizeBytes?: number;
  declaredSizeBytes?: number;
}

export interface ListImportItemsParams {
  kind: 'series' | 'episodes';
  limit?: number;
  afterRowRef?: number;
}

export interface CreateImportBatchResult {
  batch: ImportBatchDto;
  /** `true` on `201` (new batch), `false` on `200` (resumed). */
  created: boolean;
}

export interface ImportRequestOptions {
  signal?: AbortSignal;
}

function batchPath(batchId: string): string {
  return `/admin/import-batches/${encodeURIComponent(batchId)}`;
}

/** `POST /admin/import-batches` — create (201) or resume (200). */
export async function createImportBatch(
  input: CreateImportBatchInput,
  options: ImportRequestOptions = {},
): Promise<CreateImportBatchResult> {
  const { status, data } = await apiFetchWithStatus<{ batch: ImportBatchDto }>(
    '/admin/import-batches',
    { method: 'POST', json: input, signal: options.signal },
  );
  return { batch: data.batch, created: status === HTTP_CREATED };
}

/** `GET /admin/import-batches/:id`. */
export async function fetchImportBatch(
  batchId: string,
  options: ImportRequestOptions = {},
): Promise<ImportBatchDto> {
  const data = await apiFetch<{ batch: ImportBatchDto }>(batchPath(batchId), {
    signal: options.signal,
  });
  return data.batch;
}

/** `POST /admin/import-batches/:id/series` — 1–100 rows. */
export function registerImportSeries(
  batchId: string,
  rows: readonly ImportSeriesRowInput[],
  options: ImportRequestOptions = {},
): Promise<RegisterImportSeriesResponseDto> {
  return apiFetch<RegisterImportSeriesResponseDto>(
    `${batchPath(batchId)}/series`,
    { method: 'POST', json: { rows }, signal: options.signal },
  );
}

/** `POST /admin/import-batches/:id/episodes` — 1–100 rows. */
export function registerImportEpisodes(
  batchId: string,
  rows: readonly ImportEpisodeRowInput[],
  options: ImportRequestOptions = {},
): Promise<RegisterImportEpisodesResponseDto> {
  return apiFetch<RegisterImportEpisodesResponseDto>(
    `${batchPath(batchId)}/episodes`,
    { method: 'POST', json: { rows }, signal: options.signal },
  );
}

/** `GET /admin/import-batches/:id/items` — one rowRef-keyset page. */
export function fetchImportBatchItems(
  batchId: string,
  params: ListImportItemsParams,
  options: ImportRequestOptions = {},
): Promise<ImportBatchItemsResponseDto> {
  const query = new URLSearchParams({ kind: params.kind });
  if (params.limit !== undefined) {
    query.set('limit', String(params.limit));
  }
  if (params.afterRowRef !== undefined) {
    query.set('afterRowRef', String(params.afterRowRef));
  }
  return apiFetch<ImportBatchItemsResponseDto>(
    `${batchPath(batchId)}/items?${query.toString()}`,
    { signal: options.signal },
  );
}
