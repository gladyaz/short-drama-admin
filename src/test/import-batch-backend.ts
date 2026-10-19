import { http, HttpResponse } from 'msw';
import type { RequestHandler } from 'msw';
import { ApiError } from '../lib/api/errors';
import type {
  ImportBatchDto,
  ImportEpisodeItemDto,
  ImportEpisodeRowInput,
  ImportSeriesItemDto,
  ImportSeriesRowInput,
  RowIssueDto,
} from '../lib/api/import-batches';
import { FAKE_STORAGE_ORIGIN, FakeIngestion } from './fake-ingestion';

/**
 * An in-memory stand-in for the backend's `admin/import-batches` routes
 * (create/resume, get, series, episodes, items), faithful to the contract
 * points UI-1 depends on: 201 vs 200 identity, 409 IMPORT_BATCH_CONFLICT on
 * different counts, rowRef range checks, immutable rows (409
 * IMPORT_ROW_CONFLICT), series-before-episodes (409
 * IMPORT_SERIES_REGISTRATION_INCOMPLETE), and rowRef keyset paging.
 * Classification is a simplified subset of the backend's.
 *
 * Every request is recorded, so a test can prove the page never touched
 * prepare-uploads / retry / progress / complete-upload or sent a PUT:
 * catch-all handlers record such requests and answer 599.
 */

export interface RecordedRequest {
  method: string;
  path: string;
  body: unknown;
}

export interface FakeImportBackendOptions {
  existingSeries?: ReadonlyMap<string, { title: string; archived?: boolean }>;
  /** `JSON.stringify([seriesId, episodeNumber])` → existing title. */
  existingEpisodes?: ReadonlyMap<string, string>;
}

interface StoredBatch {
  dto: ImportBatchDto;
  series: Map<number, ImportSeriesRowInput>;
  episodes: Map<number, ImportEpisodeRowInput>;
  /** UI-2: the upload stage, created on the batch's first upload call. */
  ingestion?: FakeIngestion;
}

export type FailureInjector = (request: RecordedRequest) => Response | null;

export interface FakeImportBackend {
  handlers: RequestHandler[];
  requests: RecordedRequest[];
  /** Return a Response to short-circuit a request (e.g. a 500 or network error). */
  setFailure(injector: FailureInjector | null): void;
  /** In-flight request high-water mark for one route fragment. */
  maxInFlight(fragment: string): number;
  batches(): StoredBatch[];
  /** The batch's upload-stage model (created on demand). */
  ingestionOf(batchId: string): FakeIngestion;
}

const BASE = '*/admin/import-batches';
const CREATED_AT = '2026-10-17T00:00:00.000Z';

function error(status: number, code: string, message: string): Response {
  return HttpResponse.json({ statusCode: status, code, message }, { status });
}

function episodeKey(seriesId: string, episodeNumber: number): string {
  return JSON.stringify([seriesId, episodeNumber]);
}

export function createFakeImportBackend(
  options: FakeImportBackendOptions = {},
): FakeImportBackend {
  const existingSeries = options.existingSeries ?? new Map();
  const existingEpisodes = options.existingEpisodes ?? new Map();
  const byId = new Map<string, StoredBatch>();
  const requests: RecordedRequest[] = [];
  const inFlight = new Map<string, number>();
  const highWater = new Map<string, number>();
  let failure: FailureInjector | null = null;
  let nextId = 1;

  const refreshCounts = (batch: StoredBatch) => {
    batch.dto = {
      ...batch.dto,
      registeredSeries: batch.series.size,
      registeredEpisodes: batch.episodes.size,
      registrationComplete:
        batch.series.size === batch.dto.seriesCount &&
        batch.episodes.size === batch.dto.episodeCount,
    };
  };

  const record = async (request: Request): Promise<RecordedRequest> => {
    const url = new URL(request.url);
    // Only JSON API bodies are recorded; a storage PUT carries video bytes.
    const isJson = (request.headers.get('content-type') ?? '').includes(
      'application/json',
    );
    const text = isJson ? await request.clone().text() : '';
    const entry: RecordedRequest = {
      method: request.method,
      path: `${url.pathname}${url.search}`,
      body: text ? (JSON.parse(text) as unknown) : null,
    };
    requests.push(entry);
    return entry;
  };

  /** Counts overlapping requests per route; yields so overlap is real. */
  const tracked = async (
    fragment: string,
    run: () => Promise<Response>,
  ): Promise<Response> => {
    const current = (inFlight.get(fragment) ?? 0) + 1;
    inFlight.set(fragment, current);
    highWater.set(fragment, Math.max(highWater.get(fragment) ?? 0, current));
    try {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return await run();
    } finally {
      inFlight.set(fragment, (inFlight.get(fragment) ?? 1) - 1);
    }
  };

  const seriesItems = (batch: StoredBatch): ImportSeriesItemDto[] => {
    const rows = [...batch.series.values()].sort((a, b) => a.rowRef - b.rowRef);
    return rows.map((row) => {
      const issues: RowIssueDto[] = [];
      const copies = rows.filter((r) => r.seriesId === row.seriesId).length;
      if (copies > 1) {
        issues.push({
          code: 'DUPLICATE_SERIES_IN_MANIFEST',
          severity: 'error',
          message: `Series code "${row.seriesId}" appears in ${copies} rows.`,
        });
      }
      const existing = existingSeries.get(row.seriesId);
      if (existing?.archived) {
        issues.push({
          code: 'SERIES_ARCHIVED',
          severity: 'error',
          message: `Series "${row.seriesId}" is archived.`,
        });
      }
      if (existing && existing.title !== row.title) {
        issues.push({
          code: 'SERIES_TITLE_MISMATCH',
          severity: 'warning',
          message: `Series "${row.seriesId}" already exists with a different title. It will NOT be renamed.`,
        });
      }
      const invalid = issues.some((issue) => issue.severity === 'error');
      return {
        id: `${batch.dto.id}-s${row.rowRef}`,
        rowRef: row.rowRef,
        seriesId: row.seriesId,
        payload: { title: row.title },
        disposition: invalid
          ? 'invalid'
          : existing
            ? 'existing'
            : 'will_create',
        issues,
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
      };
    });
  };

  const episodeIssues = (
    row: ImportEpisodeRowInput,
    rows: readonly ImportEpisodeRowInput[],
    series: readonly ImportSeriesItemDto[],
  ): RowIssueDto[] => {
    const issues: RowIssueDto[] = [];
    const key = episodeKey(row.seriesId, row.episodeNumber);
    if (
      rows.filter((r) => episodeKey(r.seriesId, r.episodeNumber) === key)
        .length > 1
    ) {
      issues.push({
        code: 'DUPLICATE_EPISODE_IN_MANIFEST',
        severity: 'error',
        message: `Episode ${row.episodeNumber} of "${row.seriesId}" appears more than once.`,
      });
    }
    const seriesRows = series.filter((s) => s.seriesId === row.seriesId);
    if (seriesRows.some((s) => s.disposition === 'invalid')) {
      issues.push({
        code: 'SERIES_NOT_IMPORTABLE',
        severity: 'error',
        message: `Series "${row.seriesId}" is invalid in this batch.`,
      });
    } else if (seriesRows.length === 0 && !existingSeries.has(row.seriesId)) {
      issues.push({
        code: 'SERIES_NOT_REGISTERED',
        severity: 'error',
        message: `Series "${row.seriesId}" is neither in this batch nor an existing series.`,
      });
    }
    if (!existingEpisodes.has(key) && row.sourceSizeBytes === undefined) {
      issues.push({
        code: 'SOURCE_FILE_MISSING',
        severity: 'error',
        message: `No selected file was matched to "${row.sourceFilename}".`,
      });
    }
    return issues;
  };

  const episodeItems = (batch: StoredBatch): ImportEpisodeItemDto[] => {
    const rows = [...batch.episodes.values()].sort(
      (a, b) => a.rowRef - b.rowRef,
    );
    const series = seriesItems(batch);
    return rows.map((row) => {
      const issues = episodeIssues(row, rows, series);
      const invalid = issues.some((issue) => issue.severity === 'error');
      const exists = existingEpisodes.has(
        episodeKey(row.seriesId, row.episodeNumber),
      );
      const disposition = invalid
        ? 'invalid'
        : exists
          ? 'skipped_exists'
          : 'will_create';
      return {
        id: `${batch.dto.id}-e${row.rowRef}`,
        rowRef: row.rowRef,
        seriesId: row.seriesId,
        episodeNumber: row.episodeNumber,
        payload: { title: row.title },
        sourceFilename: row.sourceFilename,
        sourceSizeBytes: row.sourceSizeBytes ?? null,
        declaredSizeBytes: row.declaredSizeBytes ?? null,
        mediaId: batch.ingestion?.item(row.rowRef)?.mediaId ?? null,
        disposition,
        issues,
        ingestionState:
          batch.ingestion?.item(row.rowRef)?.ingestionState ??
          (disposition === 'will_create' ? 'not_prepared' : disposition),
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
      };
    });
  };

  /** The upload stage of a registered batch, seeded from its classification. */
  const ingestionOf = (batch: StoredBatch): FakeIngestion => {
    if (!batch.ingestion) {
      batch.ingestion = new FakeIngestion(
        episodeItems(batch).map((item) => ({
          rowRef: item.rowRef,
          sizeBytes: item.sourceSizeBytes ?? 0,
          state: item.ingestionState,
          seriesId: item.seriesId,
          episodeNumber: item.episodeNumber,
          sourceFilename: item.sourceFilename,
        })),
      );
    }
    return batch.ingestion;
  };

  const fromModel = (run: () => unknown): Response => {
    try {
      return HttpResponse.json(run() as Record<string, unknown>);
    } catch (caught) {
      if (caught instanceof ApiError) {
        return error(caught.status, caught.code, caught.message);
      }
      throw caught;
    }
  };

  const uploadRoute = async (
    request: Request,
    batchId: string,
    route: 'prepare' | 'retry',
  ): Promise<Response> => {
    const entry = await record(request);
    const injected = failure?.(entry);
    if (injected) return injected;
    const batch = byId.get(batchId);
    if (!batch) return error(404, 'IMPORT_BATCH_NOT_FOUND', 'not found');
    const rowRefs = (entry.body as { episodeRowRefs: number[] }).episodeRowRefs;
    const ingestion = ingestionOf(batch);
    return fromModel(() =>
      route === 'prepare'
        ? { batch: batch.dto, instructions: ingestion.prepare(rowRefs) }
        : { batch: batch.dto, results: ingestion.retry(rowRefs) },
    );
  };

  const progressRoute = async (
    request: Request,
    batchId: string,
  ): Promise<Response> => {
    const entry = await record(request);
    const injected = failure?.(entry);
    if (injected) return injected;
    const batch = byId.get(batchId);
    if (!batch) return error(404, 'IMPORT_BATCH_NOT_FOUND', 'not found');
    const items = episodeItems(batch);
    const count = (state: string) =>
      items.filter((item) => item.ingestionState === state).length;
    const summary = {
      totalSeries: batch.series.size,
      totalEpisodes: items.length,
      invalid: count('invalid'),
      skippedExists: count('skipped_exists'),
      notPrepared: count('not_prepared'),
      awaitingUpload: count('awaiting_upload'),
      processing: count('processing'),
      ready: count('ready'),
      failed: count('failed'),
    };
    return HttpResponse.json({
      batch: batch.dto,
      summary,
      ingestionComplete:
        batch.dto.registrationComplete &&
        items.length === batch.dto.episodeCount &&
        summary.ready + summary.skippedExists === items.length,
    });
  };

  const completeRoute = async (
    request: Request,
    mediaId: string,
  ): Promise<Response> => {
    const entry = await record(request);
    const injected = failure?.(entry);
    if (injected) return injected;
    const owner = [...byId.values()].find((batch) =>
      [...(batch.ingestion?.rows.values() ?? [])].some(
        (row) => row.mediaId === mediaId,
      ),
    );
    if (!owner?.ingestion) return error(404, 'VIDEO_NOT_FOUND', 'not found');
    const ingestion = owner.ingestion;
    return fromModel(() => {
      ingestion.complete(mediaId);
      return { id: mediaId, lifecycleState: 'ready' };
    });
  };

  const storagePut = async (
    request: Request,
    mediaId: string,
  ): Promise<Response> => {
    const entry = await record(request);
    const injected = failure?.(entry);
    if (injected) return injected;
    for (const batch of byId.values()) batch.ingestion?.storage.add(mediaId);
    return new HttpResponse(null, { status: 200 });
  };

  const registerRows = <TRow extends { rowRef: number }>(
    stored: Map<number, TRow>,
    rows: TRow[],
    declared: number,
  ): Response | null => {
    if (rows.length < 1 || rows.length > 100) {
      return error(400, 'VALIDATION_FAILED', 'rows must hold 1-100 entries');
    }
    if (rows.some((row) => row.rowRef >= declared)) {
      return error(400, 'IMPORT_ROW_REF_INVALID', 'rowRef out of range');
    }
    if (rows.some((row) => Object.values(row).some((v) => v === null))) {
      return error(400, 'VALIDATION_FAILED', 'null is not an accepted value');
    }
    const conflict = rows.some((row) => {
      const existing = stored.get(row.rowRef);
      return (
        existing !== undefined &&
        JSON.stringify(existing) !== JSON.stringify(row)
      );
    });
    if (conflict) {
      return error(
        409,
        'IMPORT_ROW_CONFLICT',
        'rowRef registered with different content',
      );
    }
    for (const row of rows) stored.set(row.rowRef, row);
    return null;
  };

  const createOrResume = async (request: Request): Promise<Response> => {
    const entry = await record(request);
    const injected = failure?.(entry);
    if (injected) return injected;
    const body = entry.body as {
      name?: string;
      manifestHash: string;
      seriesCount: number;
      episodeCount: number;
    };
    const existing = [...byId.values()].find(
      (batch) => batch.dto.manifestHash === body.manifestHash,
    );
    if (existing) {
      return existing.dto.seriesCount === body.seriesCount &&
        existing.dto.episodeCount === body.episodeCount
        ? HttpResponse.json({ batch: existing.dto }, { status: 200 })
        : error(409, 'IMPORT_BATCH_CONFLICT', 'different declared counts');
    }
    const batch: StoredBatch = {
      dto: {
        id: `batch-${nextId}`,
        name: body.name ?? null,
        manifestHash: body.manifestHash,
        seriesCount: body.seriesCount,
        episodeCount: body.episodeCount,
        registeredSeries: 0,
        registeredEpisodes: 0,
        registrationComplete: false,
        createdByUserId: 'admin-user-1',
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
      },
      series: new Map(),
      episodes: new Map(),
    };
    nextId += 1;
    refreshCounts(batch);
    byId.set(batch.dto.id, batch);
    return HttpResponse.json({ batch: batch.dto }, { status: 201 });
  };

  const register = async (
    request: Request,
    batchId: string,
    sheet: 'series' | 'episodes',
  ): Promise<Response> => {
    const entry = await record(request);
    const injected = failure?.(entry);
    if (injected) return injected;
    const batch = byId.get(batchId);
    if (!batch) return error(404, 'IMPORT_BATCH_NOT_FOUND', 'not found');
    if (sheet === 'episodes' && batch.series.size < batch.dto.seriesCount) {
      return error(
        409,
        'IMPORT_SERIES_REGISTRATION_INCOMPLETE',
        'series sheet incomplete',
      );
    }
    const rows = (entry.body as { rows: never[] }).rows;
    const rejected =
      sheet === 'series'
        ? registerRows(batch.series, rows, batch.dto.seriesCount)
        : registerRows(batch.episodes, rows, batch.dto.episodeCount);
    if (rejected) return rejected;
    refreshCounts(batch);
    const items = sheet === 'series' ? seriesItems(batch) : episodeItems(batch);
    const sent = new Set((rows as { rowRef: number }[]).map((r) => r.rowRef));
    return HttpResponse.json({
      registered: sheet === 'series' ? batch.series.size : batch.episodes.size,
      rows: items.filter((item) => sent.has(item.rowRef)),
      batch: batch.dto,
    });
  };

  const listItems = async (
    request: Request,
    batchId: string,
  ): Promise<Response> => {
    const entry = await record(request);
    const injected = failure?.(entry);
    if (injected) return injected;
    const batch = byId.get(batchId);
    if (!batch) return error(404, 'IMPORT_BATCH_NOT_FOUND', 'not found');
    const url = new URL(request.url);
    const kind = url.searchParams.get('kind');
    const limit = Number(url.searchParams.get('limit') ?? '100');
    const after = url.searchParams.get('afterRowRef');
    if (limit < 1 || limit > 200) {
      return error(400, 'VALIDATION_FAILED', 'limit out of range');
    }
    const all = kind === 'series' ? seriesItems(batch) : episodeItems(batch);
    const remaining = all.filter(
      (item) => after === null || item.rowRef > Number(after),
    );
    const items = remaining.slice(0, limit);
    const last = items[items.length - 1];
    return HttpResponse.json({
      kind,
      items,
      nextAfterRowRef: remaining.length > limit && last ? last.rowRef : null,
    });
  };

  const forbidden = async ({ request }: { request: Request }) => {
    await record(request);
    return error(599, 'UNEXPECTED_ROUTE', 'route not allowed for bulk import');
  };

  const handlers: RequestHandler[] = [
    http.post(BASE, ({ request }) => createOrResume(request)),
    http.post(`${BASE}/:id/series`, ({ request, params }) =>
      tracked('/series', () => register(request, String(params.id), 'series')),
    ),
    http.post(`${BASE}/:id/episodes`, ({ request, params }) =>
      tracked('/episodes', () =>
        register(request, String(params.id), 'episodes'),
      ),
    ),
    http.get(`${BASE}/:id/items`, ({ request, params }) =>
      listItems(request, String(params.id)),
    ),
    http.post(`${BASE}/:id/prepare-uploads`, ({ request, params }) =>
      uploadRoute(request, String(params.id), 'prepare'),
    ),
    http.post(`${BASE}/:id/retry`, ({ request, params }) =>
      uploadRoute(request, String(params.id), 'retry'),
    ),
    http.get(`${BASE}/:id/progress`, ({ request, params }) =>
      progressRoute(request, String(params.id)),
    ),
    http.post('*/admin/media/:mediaId/complete-upload', ({ request, params }) =>
      completeRoute(request, String(params.mediaId)),
    ),
    http.put(`${FAKE_STORAGE_ORIGIN}/put/:mediaId`, ({ request, params }) =>
      storagePut(request, String(params.mediaId)),
    ),
    http.get(`${BASE}/:id`, async ({ request, params }) => {
      await record(request);
      const batch = byId.get(String(params.id));
      return batch
        ? HttpResponse.json({ batch: batch.dto })
        : error(404, 'IMPORT_BATCH_NOT_FOUND', 'not found');
    }),
    // Anything else under the import API or the media API (publish, cover,
    // thumbnail, …), and any other PUT, is a contract violation: recorded
    // and refused.
    http.all(`${BASE}/*`, forbidden),
    http.all('*/admin/media/*', forbidden),
    http.put('*', forbidden),
  ];

  return {
    handlers,
    requests,
    setFailure(injector) {
      failure = injector;
    },
    maxInFlight: (fragment) => highWater.get(fragment) ?? 0,
    batches: () => [...byId.values()],
    ingestionOf: (batchId) => {
      const batch = byId.get(batchId);
      if (!batch) throw new Error(`no batch ${batchId}`);
      return ingestionOf(batch);
    },
  };
}

/** Requests the VALIDATION stage (UI-1) must never make. */
export function forbiddenRequests(
  requests: readonly RecordedRequest[],
): RecordedRequest[] {
  return requests.filter(
    (request) =>
      request.method === 'PUT' ||
      /\/prepare-uploads|\/retry|\/progress|\/complete-upload/.test(
        request.path,
      ),
  );
}

/**
 * Requests NO bulk-import stage may make: publishing, posters/covers,
 * thumbnails, or any media/import route outside the upload contract.
 */
export function outOfContractRequests(
  requests: readonly RecordedRequest[],
): RecordedRequest[] {
  return requests.filter((request) => {
    const path = request.path;
    if (request.method === 'PUT') return !path.startsWith('/put/');
    if (path.startsWith('/admin/media/')) {
      return !/^\/admin\/media\/[^/]+\/complete-upload$/.test(path);
    }
    if (path.startsWith('/admin/import-batches')) {
      return !/^\/admin\/import-batches(\/[^/]+(\/(series|episodes|prepare-uploads|retry|progress|items\?.*))?)?$/.test(
        path,
      );
    }
    return false;
  });
}
