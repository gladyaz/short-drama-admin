import { ApiError } from '../api/errors';
import {
  createImportBatch,
  fetchImportBatchItems,
  registerImportEpisodes,
  registerImportSeries,
  type ImportBatchDto,
  type ImportEpisodeItemDto,
  type ImportSeriesItemDto,
} from '../api/import-batches';
import type { PreparedManifest } from './build-manifest';
import { MAX_IMPORT_ITEMS_PAGE_SIZE } from './contract';
import {
  chunkRows,
  toEpisodeRowInput,
  toSeriesRowInput,
} from './registration-rows';
import {
  createDefaultRateLimiter,
  isAbortError,
  REGISTRATION_CONCURRENCY,
  runWithConcurrency,
  withRetry,
  type RateLimiter,
  type Sleep,
} from './request-pacing';

/**
 * UI-1's whole server conversation for one manifest:
 *
 * 1. `POST /admin/import-batches` — create (201) or resume (200) the batch
 *    whose identity is (this admin, manifestHash).
 * 2. `POST .../series` in chunks — skipped when already complete.
 * 3. `POST .../episodes` in chunks — only after every series row is in
 *    (the backend refuses earlier with IMPORT_SERIES_REGISTRATION_INCOMPLETE).
 * 4. `GET .../items` for both kinds, paged by `nextAfterRowRef` — the
 *    backend's classification is the final word on every row.
 *
 * Every step is safe to repeat: an identical resend is a server-side no-op,
 * so "Retry" simply runs the whole conversation again for the same batch.
 * Nothing here prepares uploads, mints URLs, or touches R2.
 */

export type RegistrationPhase =
  'creating' | 'series' | 'episodes' | 'loading-results' | 'done';

export interface ChunkProgress {
  done: number;
  total: number;
}

export interface RegistrationProgress {
  phase: RegistrationPhase;
  batch: ImportBatchDto | null;
  created: boolean | null;
  series: ChunkProgress;
  episodes: ChunkProgress;
  itemsLoaded: number;
  itemsTotal: number;
}

export interface RegistrationResult {
  batch: ImportBatchDto;
  created: boolean;
  seriesItems: ImportSeriesItemDto[];
  episodeItems: ImportEpisodeItemDto[];
}

export interface ImportBatchesApi {
  createImportBatch: typeof createImportBatch;
  registerImportSeries: typeof registerImportSeries;
  registerImportEpisodes: typeof registerImportEpisodes;
  fetchImportBatchItems: typeof fetchImportBatchItems;
}

export const DEFAULT_IMPORT_BATCHES_API: ImportBatchesApi = {
  createImportBatch,
  registerImportSeries,
  registerImportEpisodes,
  fetchImportBatchItems,
};

export interface RegistrationOptions {
  prepared: PreparedManifest;
  manifestHash: string;
  name?: string;
  signal?: AbortSignal;
  onProgress?: (progress: RegistrationProgress) => void;
  api?: ImportBatchesApi;
  limiter?: RateLimiter;
  concurrency?: number;
  wait?: Sleep;
}

/** A failure the operator can read; `cause` keeps the original for diagnostics. */
export class RegistrationError extends Error {
  readonly phase: RegistrationPhase;
  readonly code: string;
  /** Whether "Retry" can plausibly succeed without changing the manifest. */
  readonly retryable: boolean;
  readonly cause: unknown;

  constructor(
    phase: RegistrationPhase,
    code: string,
    message: string,
    retryable: boolean,
    cause?: unknown,
  ) {
    super(message);
    this.name = 'RegistrationError';
    this.phase = phase;
    this.code = code;
    this.retryable = retryable;
    this.cause = cause;
  }
}

type Caller = <T>(request: () => Promise<T>) => Promise<T>;

interface RunContext {
  options: RegistrationOptions;
  api: ImportBatchesApi;
  call: Caller;
  progress: RegistrationProgress;
  /** Replaces `progress` with an updated copy and reports it. */
  update: (patch: Partial<RegistrationProgress>) => void;
}

export async function runRegistration(
  options: RegistrationOptions,
): Promise<RegistrationResult> {
  const limiter = options.limiter ?? createDefaultRateLimiter();
  const { prepared, signal } = options;
  const context: RunContext = {
    options,
    api: options.api ?? DEFAULT_IMPORT_BATCHES_API,
    call: (request) =>
      withRetry(
        async () => {
          await limiter.acquire(signal);
          return request();
        },
        { signal, wait: options.wait },
      ),
    progress: {
      phase: 'creating',
      batch: null,
      created: null,
      series: { done: 0, total: 0 },
      episodes: { done: 0, total: 0 },
      itemsLoaded: 0,
      itemsTotal: prepared.seriesRows.length + prepared.episodeRows.length,
    },
    update(patch) {
      this.progress = { ...this.progress, ...patch };
      options.onProgress?.(this.progress);
    },
  };

  try {
    context.update({ phase: 'creating' });
    const { batch, created } = await context.call(() =>
      context.api.createImportBatch(
        {
          ...(options.name ? { name: options.name } : {}),
          manifestHash: options.manifestHash,
          seriesCount: prepared.seriesRows.length,
          episodeCount: prepared.episodeRows.length,
        },
        { signal },
      ),
    );
    context.update({ batch, created });

    await registerSeries(context);
    await registerEpisodes(context);
    const registered = context.progress.batch ?? batch;
    if (!registered.registrationComplete) {
      throw new RegistrationError(
        'episodes',
        'REGISTRATION_INCOMPLETE',
        `The server reports ${registered.registeredSeries}/${registered.seriesCount} series and ${registered.registeredEpisodes}/${registered.episodeCount} episodes registered. Retry to send the missing rows.`,
        true,
      );
    }

    context.update({ phase: 'loading-results', itemsLoaded: 0 });
    const seriesItems =
      registered.seriesCount === 0
        ? []
        : await loadSeriesItems(context, registered.id);
    const episodeItems = await loadEpisodeItems(context, registered.id);
    assertItemsMatchManifest(prepared, seriesItems, episodeItems);

    context.update({ phase: 'done' });
    return { batch: registered, created, seriesItems, episodeItems };
  } catch (error) {
    throw toRegistrationError(context.progress.phase, error);
  }
}

async function registerSeries(context: RunContext): Promise<void> {
  const chunks = chunkRows(
    context.options.prepared.seriesRows.map(toSeriesRowInput),
  );
  const batch = currentBatch(context);
  const alreadyDone = batch.registeredSeries >= batch.seriesCount;
  context.update({
    phase: 'series',
    series: { done: alreadyDone ? chunks.length : 0, total: chunks.length },
  });
  if (alreadyDone) return;

  await runWithConcurrency(
    chunks.map((chunk) => async () => {
      const response = await context.call(() =>
        context.api.registerImportSeries(batch.id, chunk, {
          signal: context.options.signal,
        }),
      );
      context.update({
        batch: newerBatch(currentBatch(context), response.batch),
        series: {
          ...context.progress.series,
          done: context.progress.series.done + 1,
        },
      });
    }),
    context.options.concurrency ?? REGISTRATION_CONCURRENCY,
    context.options.signal,
  );
}

async function registerEpisodes(context: RunContext): Promise<void> {
  const chunks = chunkRows(
    context.options.prepared.episodeRows.map(toEpisodeRowInput),
  );
  const batch = currentBatch(context);
  const alreadyDone = batch.registeredEpisodes >= batch.episodeCount;
  context.update({
    phase: 'episodes',
    episodes: { done: alreadyDone ? chunks.length : 0, total: chunks.length },
  });
  if (alreadyDone) return;

  await runWithConcurrency(
    chunks.map((chunk) => async () => {
      const response = await context.call(() =>
        context.api.registerImportEpisodes(batch.id, chunk, {
          signal: context.options.signal,
        }),
      );
      context.update({
        batch: newerBatch(currentBatch(context), response.batch),
        episodes: {
          ...context.progress.episodes,
          done: context.progress.episodes.done + 1,
        },
      });
    }),
    context.options.concurrency ?? REGISTRATION_CONCURRENCY,
    context.options.signal,
  );
}

function currentBatch(context: RunContext): ImportBatchDto {
  const batch = context.progress.batch;
  if (!batch) {
    throw new Error('Import batch missing after create/resume');
  }
  return batch;
}

/**
 * Chunks finish in any order; registered counts only ever grow, so the
 * response with the most registered rows is the freshest view of the batch.
 */
function newerBatch(
  current: ImportBatchDto,
  next: ImportBatchDto,
): ImportBatchDto {
  const total = (batch: ImportBatchDto) =>
    batch.registeredSeries + batch.registeredEpisodes;
  return total(next) >= total(current) ? next : current;
}

async function loadSeriesItems(
  context: RunContext,
  batchId: string,
): Promise<ImportSeriesItemDto[]> {
  const items: ImportSeriesItemDto[] = [];
  let afterRowRef: number | undefined;
  for (;;) {
    const page = await fetchItemsPage(context, batchId, 'series', afterRowRef);
    if (page.kind === 'series') items.push(...page.items);
    if (page.nextAfterRowRef === null) return items;
    afterRowRef = page.nextAfterRowRef;
  }
}

async function loadEpisodeItems(
  context: RunContext,
  batchId: string,
): Promise<ImportEpisodeItemDto[]> {
  const items: ImportEpisodeItemDto[] = [];
  let afterRowRef: number | undefined;
  for (;;) {
    const page = await fetchItemsPage(
      context,
      batchId,
      'episodes',
      afterRowRef,
    );
    if (page.kind === 'episodes') items.push(...page.items);
    if (page.nextAfterRowRef === null) return items;
    afterRowRef = page.nextAfterRowRef;
  }
}

async function fetchItemsPage(
  context: RunContext,
  batchId: string,
  kind: 'series' | 'episodes',
  afterRowRef: number | undefined,
) {
  const page = await context.call(() =>
    context.api.fetchImportBatchItems(
      batchId,
      { kind, limit: MAX_IMPORT_ITEMS_PAGE_SIZE, afterRowRef },
      { signal: context.options.signal },
    ),
  );
  context.update({
    itemsLoaded: context.progress.itemsLoaded + page.items.length,
  });
  return page;
}

/**
 * The server's rows must sit exactly where this client put them: same count,
 * and at every rowRef the same series (and episode number). Anything else
 * means the stored batch is not this manifest — refuse to show it as one.
 */
function assertItemsMatchManifest(
  prepared: PreparedManifest,
  seriesItems: readonly ImportSeriesItemDto[],
  episodeItems: readonly ImportEpisodeItemDto[],
): void {
  const seriesOk =
    seriesItems.length === prepared.seriesRows.length &&
    seriesItems.every(
      (item) => prepared.seriesRows[item.rowRef]?.tuple[0] === item.seriesId,
    );
  const episodesOk =
    episodeItems.length === prepared.episodeRows.length &&
    episodeItems.every((item) => {
      const tuple = prepared.episodeRows[item.rowRef]?.tuple;
      return tuple?.[0] === item.seriesId && tuple[1] === item.episodeNumber;
    });
  if (!seriesOk || !episodesOk) {
    throw new RegistrationError(
      'loading-results',
      'IMPORT_ROWS_DO_NOT_MATCH',
      'The rows stored on the server do not match this CSV. Do not continue with this batch; contact engineering.',
      false,
    );
  }
}

const NON_RETRYABLE_CODES = new Set([
  'IMPORT_BATCH_CONFLICT',
  'IMPORT_ROW_CONFLICT',
  'IMPORT_ROW_REF_INVALID',
  'ADMIN_ROLE_REQUIRED',
]);

const CODE_MESSAGES: Readonly<Record<string, string>> = {
  IMPORT_BATCH_CONFLICT:
    'A batch for this exact manifest already exists with different series/episode counts. This should not happen; contact engineering.',
  IMPORT_ROW_CONFLICT:
    'The server already holds different content for some rows of this batch. Do not continue with this batch; contact engineering.',
  IMPORT_ROW_REF_INVALID:
    "Some rows fall outside this batch's declared size. Contact engineering.",
  IMPORT_SERIES_REGISTRATION_INCOMPLETE:
    'The server has not received every series row yet. Retry to send them.',
  IMPORT_BATCH_NOT_FOUND:
    'The import batch no longer exists. Retry to recreate it.',
};

function toRegistrationError(
  phase: RegistrationPhase,
  error: unknown,
): unknown {
  if (error instanceof RegistrationError || isAbortError(error)) {
    return error;
  }
  if (error instanceof ApiError) {
    const message =
      CODE_MESSAGES[error.code] ??
      (error.status === 429
        ? 'The server is rate-limiting requests. Wait a minute, then retry.'
        : error.message);
    return new RegistrationError(
      phase,
      error.code,
      message,
      !NON_RETRYABLE_CODES.has(error.code),
      error,
    );
  }
  if (error instanceof TypeError) {
    return new RegistrationError(
      phase,
      'NETWORK_ERROR',
      'The network connection failed. Check your connection, then retry — rows already sent are kept.',
      true,
      error,
    );
  }
  return new RegistrationError(
    phase,
    'UNEXPECTED_ERROR',
    error instanceof Error ? error.message : 'Unexpected error.',
    true,
    error,
  );
}
