import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  csvOf,
  episodeRow,
  metadataOnlyFile,
  type CsvRow,
} from '../../test/bulk-import-fixtures';
import {
  createFakeImportBackend,
  forbiddenRequests,
  type FakeImportBackend,
} from '../../test/import-batch-backend';
import { server } from '../../test/server';
import { setUnauthorizedHandler } from '../api/client';
import type {
  ImportEpisodeRowInput,
  ImportSeriesRowInput,
} from '../api/import-batches';
import {
  buildLocalImportModel,
  manifestHashOf,
  type PreparedManifest,
} from './build-manifest';
import { parseManifestCsv } from './csv-manifest';
import type { LocalFileLike } from './file-matching';
import {
  RegistrationError,
  runRegistration,
  type RegistrationOptions,
} from './registration';
import { UNLIMITED } from './request-pacing';

/** `seriesCount` new series, each with `episodesPerSeries` episodes. */
function manifest(
  seriesCount: number,
  episodesPerSeries: number,
  options: { withFiles?: boolean } = {},
): PreparedManifest {
  const rows: CsvRow[] = [];
  const files: LocalFileLike[] = [];
  for (let series = 0; series < seriesCount; series += 1) {
    const seriesId = `S${String(series).padStart(4, '0')}`;
    for (let episode = 1; episode <= episodesPerSeries; episode += 1) {
      const name = `${seriesId}_EP${episode}.mp4`;
      rows.push(
        episodeRow({
          series_id: seriesId,
          series_title: episode === 1 ? `Series ${series}` : '',
          episode_number: String(episode),
          episode_title: `Episode ${episode}`,
          video_filename: name,
        }),
      );
      if (options.withFiles !== false) {
        files.push(metadataOnlyFile(name, 1000 + episode));
      }
    }
  }
  const model = buildLocalImportModel(parseManifestCsv(csvOf(rows)), files);
  if (!model.prepared) throw new Error('fixture manifest is not valid');
  return model.prepared;
}

let backend: FakeImportBackend;

beforeEach(() => {
  backend = createFakeImportBackend();
  server.use(...backend.handlers);
});

afterEach(() => {
  setUnauthorizedHandler(null);
});

async function register(
  prepared: PreparedManifest,
  overrides: Partial<RegistrationOptions> = {},
) {
  return runRegistration({
    prepared,
    manifestHash: await manifestHashOf(prepared),
    limiter: UNLIMITED,
    wait: async () => {},
    ...overrides,
  });
}

function bodiesOf<TRow>(path: RegExp): TRow[][] {
  return backend.requests
    .filter((request) => request.method === 'POST' && path.test(request.path))
    .map((request) => (request.body as { rows: TRow[] }).rows);
}

function kindOf(path: string): string {
  if (path.includes('/items')) return 'items';
  if (path.endsWith('/series')) return 'series';
  if (path.endsWith('/episodes')) return 'episodes';
  return 'create';
}

describe('runRegistration', () => {
  it('creates the batch (201), registers series then episodes, and loads every result', async () => {
    const result = await register(manifest(3, 4), { name: 'October drop' });

    expect(result.created).toBe(true);
    expect(result.batch).toEqual(
      expect.objectContaining({
        name: 'October drop',
        seriesCount: 3,
        episodeCount: 12,
        registrationComplete: true,
      }),
    );
    expect(result.seriesItems).toHaveLength(3);
    expect(result.episodeItems).toHaveLength(12);

    const kinds = backend.requests.map((request) => kindOf(request.path));
    expect(kinds[0]).toBe('create');
    expect(kinds.lastIndexOf('series')).toBeLessThan(kinds.indexOf('episodes'));
    expect(kinds.lastIndexOf('episodes')).toBeLessThan(kinds.indexOf('items'));
  });

  it('sends canonical rowRefs with the canonical values at each position', async () => {
    const prepared = manifest(2, 2);

    await register(prepared);

    const episodes = bodiesOf<ImportEpisodeRowInput>(/\/episodes$/).flat();
    expect(episodes.map((row) => row.rowRef).sort((a, b) => a - b)).toEqual([
      0, 1, 2, 3,
    ]);
    for (const row of episodes) {
      const canonical = prepared.episodeRows[row.rowRef];
      expect([row.seriesId, row.episodeNumber]).toEqual([
        canonical?.tuple[0],
        canonical?.tuple[1],
      ]);
    }
  });

  it('omits absent optional fields instead of sending null', async () => {
    await register(manifest(1, 2, { withFiles: false }));

    const series = bodiesOf<ImportSeriesRowInput>(/\/series$/).flat();
    const episodes = bodiesOf<ImportEpisodeRowInput>(/\/episodes$/).flat();
    expect(series[0]).not.toHaveProperty('posterFilename');
    expect(series[0]).not.toHaveProperty('posterSizeBytes');
    expect(series[0]).not.toHaveProperty('sortOrder');
    for (const row of episodes) {
      expect(row).not.toHaveProperty('sourceSizeBytes');
      expect(row).not.toHaveProperty('declaredSizeBytes');
      expect(row).not.toHaveProperty('contentKind');
      expect(Object.values(row)).not.toContain(null);
    }
  });

  it('sends the matched file size as sourceSizeBytes', async () => {
    await register(manifest(1, 1));

    expect(bodiesOf<ImportEpisodeRowInput>(/\/episodes$/)[0]?.[0]).toEqual(
      expect.objectContaining({ sourceSizeBytes: 1001 }),
    );
  });

  it('never sends more than 100 rows per series or episode request', async () => {
    await register(manifest(120, 2));

    const sizes = (path: RegExp) =>
      bodiesOf<unknown>(path)
        .map((rows) => rows.length)
        .sort((a, b) => a - b);
    expect(sizes(/\/series$/)).toEqual([20, 100]);
    expect(sizes(/\/episodes$/)).toEqual([40, 100, 100]);
  });

  it('keeps at most 3 registration requests in flight', async () => {
    await register(manifest(10, 100));

    expect(backend.maxInFlight('/episodes')).toBeGreaterThan(1);
    expect(backend.maxInFlight('/episodes')).toBeLessThanOrEqual(3);
  });

  it('pages through every item with nextAfterRowRef (200 per page)', async () => {
    await register(manifest(1, 450));

    const pages = backend.requests.filter((request) =>
      request.path.includes('kind=episodes'),
    );
    expect(pages.map((page) => page.path)).toEqual([
      expect.stringMatching(/limit=200$/),
      expect.stringMatching(/limit=200&afterRowRef=199$/),
      expect.stringMatching(/limit=200&afterRowRef=399$/),
    ]);
  });

  it('resumes (200) the same batch and skips sheets that are already complete', async () => {
    const prepared = manifest(2, 3);
    const first = await register(prepared);
    const before = backend.requests.length;

    const second = await register(prepared);

    expect(second.created).toBe(false);
    expect(second.batch.id).toBe(first.batch.id);
    expect(backend.batches()).toHaveLength(1);
    const later = backend.requests.slice(before).map((r) => kindOf(r.path));
    expect(later).not.toContain('series');
    expect(later).not.toContain('episodes');
  });

  it('surfaces 409 IMPORT_BATCH_CONFLICT as a non-retryable error', async () => {
    const prepared = manifest(1, 2);
    const hash = await manifestHashOf(prepared);
    await register(prepared);

    const failure = await runRegistration({
      prepared: manifest(1, 3),
      manifestHash: hash,
      limiter: UNLIMITED,
      wait: async () => {},
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RegistrationError);
    expect(failure).toEqual(
      expect.objectContaining({
        code: 'IMPORT_BATCH_CONFLICT',
        retryable: false,
      }),
    );
  });

  it('retries a transient chunk failure automatically', async () => {
    let failures = 0;
    backend.setFailure((request) => {
      if (request.path.endsWith('/episodes') && failures < 1) {
        failures += 1;
        return HttpResponse.json(
          { statusCode: 503, code: 'HTTP_ERROR', message: 'unavailable' },
          { status: 503 },
        );
      }
      return null;
    });
    const wait = vi.fn(async () => {});

    const result = await register(manifest(1, 3), { wait });

    expect(result.batch.registrationComplete).toBe(true);
    expect(wait).toHaveBeenCalledWith(1000, undefined);
  });

  it('stops on a persistent network failure; a retry resends identical rows and completes', async () => {
    const prepared = manifest(2, 150);
    let episodeChunks = 0;
    backend.setFailure((request) => {
      if (!request.path.endsWith('/episodes')) return null;
      episodeChunks += 1;
      return episodeChunks > 1 ? HttpResponse.error() : null;
    });

    const failure = await register(prepared).catch((error: unknown) => error);

    expect(failure).toEqual(
      expect.objectContaining({
        code: 'NETWORK_ERROR',
        retryable: true,
        phase: 'episodes',
      }),
    );
    const partial = backend.batches()[0]?.episodes.size ?? 0;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(300);

    backend.setFailure(null);
    const retried = await register(prepared);

    expect(retried.created).toBe(false);
    expect(retried.batch.registrationComplete).toBe(true);
    expect(retried.episodeItems).toHaveLength(300);
  });

  it('uses the global session behaviour on 401 and does not retry it', async () => {
    const onUnauthorized = vi.fn(async () => false);
    setUnauthorizedHandler(onUnauthorized);
    backend.setFailure(() =>
      HttpResponse.json(
        {
          statusCode: 401,
          code: 'INVALID_ACCESS_TOKEN',
          message: 'Invalid or expired access token',
        },
        { status: 401 },
      ),
    );

    const failure = await register(manifest(1, 1)).catch(
      (error: unknown) => error,
    );

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(failure).toEqual(
      expect.objectContaining({
        code: 'INVALID_ACCESS_TOKEN',
        phase: 'creating',
      }),
    );
    expect(backend.requests).toHaveLength(1);
  });

  it('stops at once when aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      register(manifest(1, 1), { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(backend.requests).toEqual([]);
  });

  it('only ever calls create, series, episodes and items — never prepare/retry/progress/complete-upload or PUT', async () => {
    await register(manifest(5, 20));

    expect(forbiddenRequests(backend.requests)).toEqual([]);
    for (const request of backend.requests) {
      expect(request.path).toMatch(
        /^\/admin\/import-batches(\/[^/]+\/(series|episodes|items\?.*))?$/,
      );
    }
  });
});
