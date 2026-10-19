import { ApiError } from '../lib/api/errors';
import type {
  ImportBatchDto,
  ImportEpisodeItemDto,
  ImportIngestionState,
  ImportRetryRowResultDto,
  ImportUploadInstructionDto,
  PrepareUploadRowDto,
} from '../lib/api/import-batches';
import type { ServerEpisodeRow } from '../lib/bulk-import/upload-plan';
import type { UploadSessionApi } from '../lib/bulk-import/upload-session-types';
import {
  UploadCancelledError,
  type UploadAdapter,
  type UploadAdapterParams,
} from '../lib/upload/upload-adapter';
import {
  UploadFailedError,
  UploadNetworkError,
} from '../lib/upload/xhr-upload-adapter';

/**
 * An in-memory model of the backend's upload stage for one batch (Slices
 * 2B-5/2B-6), faithful to the semantics UI-2 relies on:
 *
 * - prepare: `not_prepared` → ONE draft per row (never a second), fresh URL;
 *   `awaiting_upload` → same draft, fresh URL; handed-off → already_uploaded;
 *   occupied slot → skipped_exists.
 * - complete-upload: draft + object present → processing; a repeat → 400
 *   INVALID_MEDIA_LIFECYCLE_TRANSITION; no object → 409 MEDIA_FILE_NOT_FOUND.
 * - retry: not_prepared → prepared; awaiting_upload → upload_url_reissued;
 *   failed → transcode_retried; everything else → none.
 * - the transcode worker is driven explicitly with {@link FakeIngestion.settle}.
 *
 * Counters (`draftsCreated`, `completeCalls`, PUTs) let tests prove there
 * are no duplicate drafts, PUTs or completions.
 */

interface FakeRow {
  rowRef: number;
  seriesId: string;
  episodeNumber: number;
  sourceFilename: string;
  sizeBytes: number;
  state: ImportIngestionState;
  mediaId: string | null;
}

export interface FakeRowSeed {
  rowRef: number;
  sizeBytes: number;
  state?: ImportIngestionState;
  seriesId?: string;
  episodeNumber?: number;
  sourceFilename?: string;
}

export const FAKE_STORAGE_ORIGIN = 'https://r2.example';

const NO_MEDIA: ReadonlySet<ImportIngestionState> = new Set([
  'not_prepared',
  'invalid',
  'skipped_exists',
]);

export const FAKE_BATCH: ImportBatchDto = {
  id: 'batch-1',
  name: null,
  manifestHash: `v1:${'0'.repeat(64)}`,
  seriesCount: 1,
  episodeCount: 1,
  registeredSeries: 1,
  registeredEpisodes: 1,
  registrationComplete: true,
  createdByUserId: 'admin-user-1',
  createdAt: '2026-10-17T00:00:00.000Z',
  updatedAt: '2026-10-17T00:00:00.000Z',
};

function apiError(status: number, code: string): ApiError {
  return new ApiError(status, code, code);
}

export class FakeIngestion {
  readonly rows = new Map<number, FakeRow>();
  /** mediaIds whose source object exists in "storage". */
  readonly storage = new Set<string>();
  draftsCreated = 0;
  urlsIssued = 0;
  readonly prepareCalls: number[][] = [];
  readonly retryCalls: number[][] = [];
  readonly completeCalls: string[] = [];
  /** URL lifetime; tests shrink it to exercise expiry. */
  urlLifetimeMs = 15 * 60 * 1000;
  now: () => number = () => Date.now();

  constructor(seeds: readonly FakeRowSeed[]) {
    for (const seed of seeds) {
      const episodeNumber = seed.episodeNumber ?? seed.rowRef + 1;
      const state = seed.state ?? 'not_prepared';
      const mediaId = NO_MEDIA.has(state) ? null : this.newMediaId();
      if (mediaId && state !== 'awaiting_upload') this.storage.add(mediaId);
      this.rows.set(seed.rowRef, {
        rowRef: seed.rowRef,
        seriesId: seed.seriesId ?? 'S1',
        episodeNumber,
        sourceFilename: seed.sourceFilename ?? `EP${episodeNumber}.mp4`,
        sizeBytes: seed.sizeBytes,
        state,
        mediaId,
      });
    }
  }

  private newMediaId(): string {
    this.draftsCreated += 1;
    return `media-${this.draftsCreated}`;
  }

  private instruction(row: FakeRow): ImportUploadInstructionDto {
    this.urlsIssued += 1;
    return {
      url: `${FAKE_STORAGE_ORIGIN}/put/${row.mediaId}?sig=${this.urlsIssued}`,
      key: `admin-media/${row.mediaId}/source`,
      expiresAt: new Date(this.now() + this.urlLifetimeMs).toISOString(),
      method: 'PUT',
      contentType: 'video/mp4',
      sizeBytes: row.sizeBytes,
    };
  }

  private rowOf(rowRef: number): FakeRow {
    const row = this.rows.get(rowRef);
    if (!row) throw apiError(400, 'IMPORT_ROW_REF_INVALID');
    return row;
  }

  private assertGroup(rowRefs: readonly number[]): void {
    if (rowRefs.length < 1 || rowRefs.length > 25) {
      throw apiError(400, 'VALIDATION_FAILED');
    }
  }

  prepare(rowRefs: readonly number[]): PrepareUploadRowDto[] {
    this.assertGroup(rowRefs);
    this.prepareCalls.push([...rowRefs]);
    if ([...this.rows.values()].some((row) => row.state === 'invalid')) {
      throw apiError(409, 'IMPORT_BATCH_HAS_INVALID_ROWS');
    }
    return [...new Set(rowRefs)]
      .sort((a, b) => a - b)
      .map((rowRef): PrepareUploadRowDto => {
        const row = this.rowOf(rowRef);
        if (row.state === 'skipped_exists') {
          return {
            rowRef,
            mediaId: null,
            status: 'skipped_exists',
            upload: null,
          };
        }
        if (row.state === 'not_prepared') {
          row.mediaId = this.newMediaId();
          row.state = 'awaiting_upload';
        }
        if (row.state === 'awaiting_upload') {
          return {
            rowRef,
            mediaId: row.mediaId,
            status: 'upload',
            upload: this.instruction(row),
          };
        }
        return {
          rowRef,
          mediaId: row.mediaId,
          status: 'already_uploaded',
          upload: null,
        };
      });
  }

  retry(rowRefs: readonly number[]): ImportRetryRowResultDto[] {
    this.assertGroup(rowRefs);
    this.retryCalls.push([...rowRefs]);
    return [...new Set(rowRefs)]
      .sort((a, b) => a - b)
      .map((rowRef): ImportRetryRowResultDto => {
        const row = this.rowOf(rowRef);
        const before = row.state;
        if (before === 'not_prepared') {
          row.mediaId = this.newMediaId();
          row.state = 'awaiting_upload';
        } else if (before === 'failed') {
          row.state = 'processing';
        }
        const action: ImportRetryRowResultDto['action'] =
          before === 'not_prepared'
            ? 'prepared'
            : before === 'awaiting_upload'
              ? 'upload_url_reissued'
              : before === 'failed'
                ? 'transcode_retried'
                : 'none';
        const upload =
          action === 'prepared' || action === 'upload_url_reissued'
            ? this.instruction(row)
            : null;
        return {
          rowRef,
          mediaId: row.mediaId,
          before,
          after: row.state,
          action,
          upload,
          error: null,
        };
      });
  }

  complete(mediaId: string): void {
    this.completeCalls.push(mediaId);
    const row = [...this.rows.values()].find((r) => r.mediaId === mediaId);
    if (!row) throw apiError(404, 'VIDEO_NOT_FOUND');
    if (row.state !== 'awaiting_upload') {
      throw apiError(400, 'INVALID_MEDIA_LIFECYCLE_TRANSITION');
    }
    if (!this.storage.has(mediaId)) {
      throw apiError(409, 'MEDIA_FILE_NOT_FOUND');
    }
    row.state = 'processing';
  }

  /** The transcode worker finishing some (or all) processing rows. */
  settle(outcome: 'ready' | 'failed', rowRefs?: readonly number[]): void {
    for (const row of this.rows.values()) {
      if (row.state !== 'processing') continue;
      if (rowRefs && !rowRefs.includes(row.rowRef)) continue;
      row.state = outcome;
    }
  }

  item(rowRef: number): ImportEpisodeItemDto | null {
    const row = this.rows.get(rowRef);
    if (!row) return null;
    const disposition =
      row.state === 'skipped_exists' || row.state === 'invalid'
        ? row.state
        : 'will_create';
    return {
      id: `row-${rowRef}`,
      rowRef,
      seriesId: row.seriesId,
      episodeNumber: row.episodeNumber,
      payload: { title: `Episode ${row.episodeNumber}` },
      sourceFilename: row.sourceFilename,
      sourceSizeBytes: row.sizeBytes,
      declaredSizeBytes: null,
      mediaId: row.mediaId,
      disposition,
      issues: [],
      ingestionState: row.state,
      createdAt: FAKE_BATCH.createdAt,
      updatedAt: FAKE_BATCH.updatedAt,
    };
  }

  serverRows(): ServerEpisodeRow[] {
    return [...this.rows.values()].map((row) => ({
      rowRef: row.rowRef,
      seriesId: row.seriesId,
      episodeNumber: row.episodeNumber,
      title: `Episode ${row.episodeNumber}`,
      sourceFilename: row.sourceFilename,
      sourceSizeBytes: row.sizeBytes,
      mediaId: row.mediaId,
      ingestionState: row.state,
    }));
  }

  /** An in-process `UploadSessionApi` over this model (no HTTP). */
  api(): UploadSessionApi {
    return {
      prepare: async (_batchId, rowRefs) => ({
        batch: FAKE_BATCH,
        instructions: this.prepare(rowRefs),
      }),
      retry: async (_batchId, rowRefs) => ({
        batch: FAKE_BATCH,
        results: this.retry(rowRefs),
      }),
      complete: async (mediaId) => this.complete(mediaId),
      fetchRow: async (_batchId, rowRef) => this.item(rowRef),
    };
  }
}

export interface RecordingAdapterOptions {
  /** mediaIds whose NEXT PUT fails with the given HTTP status. */
  failNext?: Map<string, number>;
  /** Per-PUT delay, so concurrency and pause can be observed. */
  delayMs?: number;
  /** mediaIds whose NEXT PUT fails at the network level (connection lost). */
  dropNext?: Set<string>;
}

export interface RecordedPut {
  url: string;
  mediaId: string;
  contentType: string | undefined;
  fileName: string;
  size: number;
}

/**
 * A mock upload transport bound to a {@link FakeIngestion}: a successful
 * PUT puts the object into the fake storage. It records every PUT and the
 * peak number in flight, and never reads file contents.
 */
export class RecordingAdapter implements UploadAdapter {
  readonly puts: RecordedPut[] = [];
  inFlight = 0;
  peakInFlight = 0;

  constructor(
    private readonly fake: FakeIngestion,
    private readonly options: RecordingAdapterOptions = {},
  ) {}

  async upload(params: UploadAdapterParams): Promise<void> {
    const { url, file, contentType, onProgress, signal } = params;
    if (signal?.aborted) throw new UploadCancelledError();
    const mediaId = new URL(url).pathname.split('/').pop() ?? '';
    this.puts.push({
      url,
      mediaId,
      contentType,
      fileName: file.name,
      size: file.size,
    });
    this.inFlight += 1;
    this.peakInFlight = Math.max(this.peakInFlight, this.inFlight);
    try {
      await this.wait(signal);
      if (this.options.dropNext?.delete(mediaId)) {
        throw new UploadNetworkError();
      }
      const failure = this.options.failNext?.get(mediaId);
      if (failure !== undefined) {
        this.options.failNext?.delete(mediaId);
        throw new UploadFailedError(failure);
      }
      onProgress?.({
        loadedBytes: file.size,
        totalBytes: file.size,
        percent: 100,
      });
      this.fake.storage.add(mediaId);
    } finally {
      this.inFlight -= 1;
    }
  }

  private wait(signal?: AbortSignal): Promise<void> {
    const delayMs = this.options.delayMs ?? 0;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, delayMs);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new UploadCancelledError());
        },
        { once: true },
      );
    });
  }
}
