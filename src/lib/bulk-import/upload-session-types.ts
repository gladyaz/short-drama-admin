import {
  fetchImportBatchItems,
  prepareImportUploads,
  retryImportRows,
  type ImportEpisodeItemDto,
  type ImportIngestionState,
  type PrepareImportUploadsResponseDto,
  type RetryImportRowsResponseDto,
} from '../api/import-batches';
import { completeMediaUpload } from '../api/media';
import type { UploadAdapter } from '../upload/upload-adapter';
import type { LocalFileLike } from './file-matching';
import type { RateLimiter, Sleep } from './request-pacing';
import type { UploadIssue } from './upload-errors';
import type { ServerEpisodeRow } from './upload-plan';

/**
 * Types and the default API wiring of the UI-2 upload executor
 * (`upload-session.ts`). The API surface is exactly the upload contract:
 * prepare-uploads, retry, a one-row items lookup, and the EXISTING
 * complete-upload — nothing that publishes or touches posters.
 */

export interface UploadSessionApi {
  prepare(
    batchId: string,
    rowRefs: readonly number[],
    options: { signal?: AbortSignal },
  ): Promise<PrepareImportUploadsResponseDto>;
  retry(
    batchId: string,
    rowRefs: readonly number[],
    options: { signal?: AbortSignal },
  ): Promise<RetryImportRowsResponseDto>;
  /** The EXISTING `POST /admin/media/:id/complete-upload`. */
  complete(mediaId: string): Promise<unknown>;
  /** Read-only lookup of one episode row (an items page of one). */
  fetchRow(
    batchId: string,
    rowRef: number,
    options: { signal?: AbortSignal },
  ): Promise<ImportEpisodeItemDto | null>;
}

export const DEFAULT_UPLOAD_SESSION_API: UploadSessionApi = {
  prepare: prepareImportUploads,
  retry: retryImportRows,
  complete: (mediaId) => completeMediaUpload(mediaId),
  fetchRow: async (batchId, rowRef, options) => {
    const page = await fetchImportBatchItems(
      batchId,
      {
        kind: 'episodes',
        limit: 1,
        ...(rowRef > 0 ? { afterRowRef: rowRef - 1 } : {}),
      },
      options,
    );
    const item = page.kind === 'episodes' ? page.items[0] : undefined;
    return item?.rowRef === rowRef ? item : null;
  },
};

export type LocalUploadStatus =
  | 'queued'
  | 'preparing'
  | 'uploading'
  | 'completing'
  /** complete-upload confirmed: the backend pipeline owns the row now. */
  | 'processing'
  | 'skipped'
  | 'paused'
  | 'error';

export interface LocalRowState {
  status: LocalUploadStatus;
  mediaId: string | null;
  issue: UploadIssue | null;
  /** The PUT succeeded but complete-upload is not confirmed yet. */
  uploaded: boolean;
}

export type SessionPhase = 'idle' | 'running' | 'paused' | 'finished';

export interface SessionSnapshot {
  phase: SessionPhase;
  /** Why the session paused itself (null for an operator pause). */
  pauseReason: UploadIssue | null;
  /** Only rows this session has touched. */
  rows: ReadonlyMap<number, LocalRowState>;
  /** Backend states learned from this session's own API responses. */
  serverStates: ReadonlyMap<number, LearnedState>;
  activeRowRefs: readonly number[];
  /** Bytes of the files this session set out to upload. */
  sessionBytes: number;
  version: number;
}

/** A backend state this session learned, and when (for freshness merges). */
export interface LearnedState {
  state: ImportIngestionState;
  at: number;
}

export interface ActiveUpload {
  rowRef: number;
  loadedBytes: number;
  totalBytes: number;
}

export interface UploadSessionOptions {
  batchId: string;
  adapter: UploadAdapter;
  /** The trusted canonical rowRef → File map (may change after re-selection). */
  fileFor: (rowRef: number) => LocalFileLike | undefined;
  rowFor: (rowRef: number) => ServerEpisodeRow | undefined;
  api?: UploadSessionApi;
  limiter?: RateLimiter;
  wait?: Sleep;
  now?: () => number;
  concurrency?: number;
  prepareGroupSize?: number;
  snapshotThrottleMs?: number;
}
