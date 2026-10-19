import { describe, expect, it } from 'vitest';
import { metadataOnlyFile } from '../../test/bulk-import-fixtures';
import {
  FAKE_BATCH,
  FakeIngestion,
  RecordingAdapter,
  type FakeRowSeed,
  type RecordingAdapterOptions,
} from '../../test/fake-ingestion';
import { ApiError } from '../api/errors';
import type { LocalFileLike } from './file-matching';
import { UNLIMITED } from './request-pacing';
import type { ServerEpisodeRow } from './upload-plan';
import { UploadSession } from './upload-session';
import { PREPARE_GROUP_SIZE, UPLOAD_CONCURRENCY } from './upload-session-rules';
import type { SessionSnapshot, UploadSessionApi } from './upload-session-types';

interface Harness {
  fake: FakeIngestion;
  adapter: RecordingAdapter;
  session: UploadSession;
}

interface HarnessOptions {
  adapter?: RecordingAdapterOptions;
  api?: (fake: FakeIngestion) => UploadSessionApi;
  files?: Map<number, LocalFileLike>;
  now?: () => number;
  snapshotThrottleMs?: number;
}

function harness(
  seeds: readonly FakeRowSeed[],
  options: HarnessOptions = {},
): Harness {
  const fake = new FakeIngestion(seeds);
  const rows = new Map<number, ServerEpisodeRow>(
    fake.serverRows().map((row) => [row.rowRef, row]),
  );
  const files =
    options.files ??
    new Map(
      fake
        .serverRows()
        .map((row) => [
          row.rowRef,
          metadataOnlyFile(row.sourceFilename, row.sourceSizeBytes ?? 0),
        ]),
    );
  const adapter = new RecordingAdapter(fake, options.adapter);
  const session = new UploadSession({
    batchId: 'batch-1',
    adapter,
    api: options.api ? options.api(fake) : fake.api(),
    fileFor: (rowRef) => files.get(rowRef),
    rowFor: (rowRef) => rows.get(rowRef),
    limiter: UNLIMITED,
    wait: async () => {},
    now: options.now,
    snapshotThrottleMs: options.snapshotThrottleMs ?? 0,
  });
  return { fake, adapter, session };
}

function seeds(count: number): FakeRowSeed[] {
  return Array.from({ length: count }, (_, rowRef) => ({
    rowRef,
    sizeBytes: 1000 + rowRef,
  }));
}

/** Resolves with the first snapshot that satisfies `predicate`. */
function until(
  session: UploadSession,
  predicate: (snapshot: SessionSnapshot) => boolean,
): Promise<SessionSnapshot> {
  return new Promise((resolve) => {
    let unsubscribe: () => void = () => {};
    const check = () => {
      const snapshot = session.getSnapshot();
      if (predicate(snapshot)) {
        unsubscribe();
        resolve(snapshot);
      }
    };
    unsubscribe = session.subscribe(check);
    check();
  });
}

const finished = (session: UploadSession) =>
  until(session, (snapshot) => snapshot.phase === 'finished');

function statuses(snapshot: SessionSnapshot): Record<number, string> {
  return Object.fromEntries(
    [...snapshot.rows].map(([rowRef, row]) => [rowRef, row.status]),
  );
}

describe('UploadSession — normal flow', () => {
  it('prepares, PUTs each file directly with the signed content type, then completes', async () => {
    const { fake, adapter, session } = harness(seeds(4));

    session.start([0, 1, 2, 3]);
    const snapshot = await finished(session);

    expect(statuses(snapshot)).toEqual({
      0: 'processing',
      1: 'processing',
      2: 'processing',
      3: 'processing',
    });
    expect(adapter.puts.map((put) => put.contentType)).toEqual(
      Array(4).fill('video/mp4'),
    );
    expect(adapter.puts.map((put) => put.fileName).sort()).toEqual([
      'EP1.mp4',
      'EP2.mp4',
      'EP3.mp4',
      'EP4.mp4',
    ]);
    expect([...fake.completeCalls].sort()).toEqual([
      'media-1',
      'media-2',
      'media-3',
      'media-4',
    ]);
    expect(fake.draftsCreated).toBe(4);
    expect(fake.retryCalls).toEqual([]);
  });

  it('keeps at most 3 PUTs in flight and prepares in small rolling groups', async () => {
    const { fake, adapter, session } = harness(seeds(40), {
      adapter: { delayMs: 2 },
    });

    session.start(Array.from({ length: 40 }, (_, i) => i));
    await finished(session);

    expect(adapter.peakInFlight).toBeLessThanOrEqual(UPLOAD_CONCURRENCY);
    expect(adapter.peakInFlight).toBeGreaterThan(1);
    expect(
      Math.max(...fake.prepareCalls.map((call) => call.length)),
    ).toBeLessThanOrEqual(PREPARE_GROUP_SIZE);
    // Never all 40 URLs at once: each group is prepared as the buffer drains.
    expect(fake.prepareCalls.length).toBeGreaterThanOrEqual(
      Math.ceil(40 / PREPARE_GROUP_SIZE),
    );
    expect(fake.urlsIssued).toBe(40);
  });

  it('B: rows already handed off get no PUT, no complete-upload and no new draft', async () => {
    const { fake, adapter, session } = harness([
      { rowRef: 0, sizeBytes: 10, state: 'processing' },
      { rowRef: 1, sizeBytes: 11 },
    ]);

    session.start([0, 1]);
    const snapshot = await finished(session);

    // Row 0 has a draft, so it goes to retry (never prepare); the server
    // answers `none` and its own state (processing) speaks for it.
    expect(statuses(snapshot)).toEqual({ 1: 'processing' });
    expect(fake.prepareCalls).toEqual([[1]]);
    expect(fake.retryCalls).toEqual([[0]]);
    expect(fake.draftsCreated).toBe(2);
    expect(adapter.puts.map((put) => put.mediaId)).toEqual(['media-2']);
    expect(fake.completeCalls).toEqual(['media-2']);
  });

  it('C: skipped_exists rows get no PUT and no complete-upload', async () => {
    const { fake, adapter, session } = harness([
      { rowRef: 0, sizeBytes: 10, state: 'skipped_exists' },
    ]);

    session.start([0]);
    const snapshot = await finished(session);

    expect(statuses(snapshot)).toEqual({ 0: 'skipped' });
    expect(adapter.puts).toEqual([]);
    expect(fake.completeCalls).toEqual([]);
  });
});

describe('UploadSession — file integrity', () => {
  it('F: never prepares or PUTs a row without its File', async () => {
    const { fake, adapter, session } = harness(seeds(2), {
      files: new Map([[1, metadataOnlyFile('EP2.mp4', 1001)]]),
    });

    session.start([0, 1]);
    const snapshot = await finished(session);

    expect(snapshot.rows.get(0)).toEqual(
      expect.objectContaining({
        status: 'error',
        issue: expect.objectContaining({ code: 'FILE_REQUIRED' }),
      }),
    );
    expect(fake.prepareCalls.flat()).toEqual([1]);
    expect(adapter.puts.map((put) => put.fileName)).toEqual(['EP2.mp4']);
  });

  it('refuses a File whose name or size no longer matches the row', async () => {
    const { fake, adapter, session } = harness(seeds(2), {
      files: new Map([
        [0, metadataOnlyFile('EP1.mp4', 999)],
        [1, metadataOnlyFile('OTHER.mp4', 1001)],
      ]),
    });

    session.start([0, 1]);
    const snapshot = await finished(session);

    expect(snapshot.rows.get(0)?.issue?.code).toBe('FILE_MISMATCH');
    expect(snapshot.rows.get(1)?.issue?.code).toBe('FILE_MISMATCH');
    expect(adapter.puts).toEqual([]);
    expect(fake.completeCalls).toEqual([]);
  });
});

describe('UploadSession — failures and recovery', () => {
  it('A: a failed PUT is not completed; retry reissues a URL for the SAME draft and succeeds', async () => {
    const { fake, adapter, session } = harness(seeds(1), {
      adapter: { failNext: new Map([['media-1', 500]]) },
    });

    session.start([0]);
    const failed = await finished(session);
    expect(failed.rows.get(0)).toEqual(
      expect.objectContaining({
        status: 'error',
        mediaId: 'media-1',
        issue: expect.objectContaining({ code: 'UPLOAD_FAILED' }),
      }),
    );
    expect(fake.completeCalls).toEqual([]);

    session.retry([0]);
    await until(
      session,
      (s) => s.phase === 'finished' && s.rows.get(0)?.status === 'processing',
    );

    expect(fake.retryCalls).toEqual([[0]]);
    expect(adapter.puts.map((put) => put.mediaId)).toEqual([
      'media-1',
      'media-1',
    ]);
    expect(adapter.puts[0]?.url).not.toBe(adapter.puts[1]?.url);
    expect(fake.completeCalls).toEqual(['media-1']);
    expect(fake.draftsCreated).toBe(1);
  });

  it('upload_url_failed keeps the row and its draft for retry', async () => {
    const { fake, session } = harness(seeds(1), {
      api: (model) => ({
        ...model.api(),
        prepare: async (_batchId, rowRefs) => {
          model.prepare(rowRefs);
          return {
            batch: FAKE_BATCH,
            instructions: [
              {
                rowRef: 0,
                mediaId: 'media-1',
                status: 'upload_url_failed',
                upload: null,
              },
            ],
          };
        },
      }),
    });

    session.start([0]);
    const snapshot = await finished(session);

    expect(snapshot.rows.get(0)).toEqual(
      expect.objectContaining({
        status: 'error',
        mediaId: 'media-1',
        issue: expect.objectContaining({ code: 'UPLOAD_URL_FAILED' }),
      }),
    );
    expect(fake.draftsCreated).toBe(1);
  });

  it('a URL about to expire is replaced through retry before the PUT starts', async () => {
    const now = Date.parse('2026-10-17T00:00:00.000Z');
    const { fake, adapter, session } = harness(seeds(1), { now: () => now });
    fake.now = () => now;
    fake.urlLifetimeMs = 60 * 1000; // under the 2-minute safety margin

    session.start([0]);
    await finished(session);

    expect(fake.retryCalls).toEqual([[0]]);
    expect(adapter.puts).toHaveLength(1);
    expect(adapter.puts[0]?.url).toContain('sig=2');
    expect(fake.completeCalls).toEqual(['media-1']);
  });

  it('a lost complete-upload answer is resolved by reading the row — never by re-preparing', async () => {
    let first = true;
    const { fake, session } = harness(seeds(1), {
      api: (model) => ({
        ...model.api(),
        complete: async (mediaId) => {
          model.complete(mediaId); // the server DID complete it…
          if (first) {
            first = false;
            throw new TypeError('Failed to fetch'); // …but the answer was lost
          }
        },
      }),
    });

    session.start([0]);
    const snapshot = await finished(session);

    // The automatic resend hit INVALID_MEDIA_LIFECYCLE_TRANSITION; the row
    // was then looked up (processing).
    expect(snapshot.rows.get(0)?.status).toBe('processing');
    expect(fake.prepareCalls).toEqual([[0]]);
    expect(fake.draftsCreated).toBe(1);
  });

  it('completes again only when the row is still a draft after unconfirmed answers', async () => {
    let calls = 0;
    const { fake, session } = harness(seeds(1), {
      api: (model) => ({
        ...model.api(),
        complete: async (mediaId) => {
          calls += 1;
          if (calls <= 3) throw new ApiError(503, 'HTTP_ERROR', 'unavailable');
          model.complete(mediaId);
        },
      }),
    });

    session.start([0]);
    const snapshot = await finished(session);

    expect(snapshot.rows.get(0)?.status).toBe('processing');
    expect(fake.rows.get(0)?.state).toBe('processing');
    expect(calls).toBe(4);
    expect(fake.draftsCreated).toBe(1);
  });

  it('retry checks the File before any side effect; a failed transcode needs none', async () => {
    const { fake, adapter, session } = harness(
      [
        { rowRef: 0, sizeBytes: 10 },
        { rowRef: 1, sizeBytes: 11, state: 'failed' },
      ],
      { files: new Map([[0, metadataOnlyFile('EP1.mp4', 7)]]) },
    );
    const draftsBefore = fake.draftsCreated;

    session.retry([0, 1]);
    const snapshot = await finished(session);

    expect(snapshot.rows.get(0)?.issue?.code).toBe('FILE_MISMATCH');
    expect(fake.retryCalls).toEqual([[1]]);
    expect(fake.rows.get(1)?.state).toBe('processing');
    expect(fake.draftsCreated).toBe(draftsBefore);
    expect(adapter.puts).toEqual([]);
  });

  it('a mass retry rolls in small groups and reuses every existing draft', async () => {
    const rows = Array.from({ length: 20 }, (_, rowRef) => ({
      rowRef,
      sizeBytes: 1000 + rowRef,
      state: 'awaiting_upload' as const,
    }));
    const { fake, adapter, session } = harness(rows);
    const draftsBefore = fake.draftsCreated;

    session.retry(rows.map((row) => row.rowRef));
    const snapshot = await finished(session);

    expect(Object.values(statuses(snapshot))).toEqual(
      Array(20).fill('processing'),
    );
    expect(fake.retryCalls.length).toBeGreaterThan(1);
    for (const call of fake.retryCalls) {
      expect(call.length).toBeLessThanOrEqual(PREPARE_GROUP_SIZE);
    }
    expect(fake.prepareCalls).toEqual([]);
    expect(fake.draftsCreated).toBe(draftsBefore);
    expect(adapter.puts).toHaveLength(20);
  });

  it('a dropped connection during complete-upload pauses; Resume confirms without re-uploading', async () => {
    let offline = true;
    const { fake, adapter, session } = harness(seeds(1), {
      api: (model) => ({
        ...model.api(),
        complete: async (mediaId) => {
          if (offline) throw new TypeError('Failed to fetch');
          model.complete(mediaId);
        },
      }),
    });

    session.start([0]);
    const paused = await until(session, (s) => s.phase === 'paused');
    expect(paused.pauseReason?.code).toBe('NETWORK_ERROR');
    expect(paused.rows.get(0)).toEqual(
      expect.objectContaining({ status: 'paused', uploaded: true }),
    );

    offline = false;
    session.resume();
    const snapshot = await finished(session);
    expect(snapshot.rows.get(0)?.status).toBe('processing');
    expect(adapter.puts).toHaveLength(1);
    expect(fake.draftsCreated).toBe(1);
    expect(fake.retryCalls).toEqual([]);
  });

  it('keeps an unconfirmed upload retryable by completing it, without re-uploading', async () => {
    let completeWorks = false;
    const { fake, adapter, session } = harness(seeds(1), {
      api: (model) => ({
        ...model.api(),
        complete: async (mediaId) => {
          if (!completeWorks) {
            throw new ApiError(503, 'HTTP_ERROR', 'unavailable');
          }
          model.complete(mediaId);
        },
        fetchRow: async () => {
          throw new ApiError(503, 'HTTP_ERROR', 'unavailable');
        },
      }),
    });

    session.start([0]);
    const unconfirmed = await finished(session);
    expect(unconfirmed.rows.get(0)).toEqual(
      expect.objectContaining({
        status: 'error',
        uploaded: true,
        issue: expect.objectContaining({ code: 'COMPLETE_UNCONFIRMED' }),
      }),
    );

    completeWorks = true;
    session.retry([0]);
    const snapshot = await until(
      session,
      (s) => s.phase === 'finished' && s.rows.get(0)?.status === 'processing',
    );

    expect(snapshot.rows.get(0)?.uploaded).toBe(false);
    expect(adapter.puts).toHaveLength(1);
    expect(fake.retryCalls).toEqual([]);
  });

  it('D: a failed transcode is retried through retry → transcode_retried, with no PUT or complete', async () => {
    const { fake, adapter, session } = harness([
      { rowRef: 0, sizeBytes: 10, state: 'failed' },
    ]);

    session.retry([0]);
    const snapshot = await until(
      session,
      (s) => s.phase === 'finished' && s.rows.get(0)?.status === 'processing',
    );

    expect(snapshot.serverStates.get(0)?.state).toBe('processing');
    expect(fake.retryCalls).toEqual([[0]]);
    expect(adapter.puts).toEqual([]);
    expect(fake.completeCalls).toEqual([]);
  });

  it('a retried row whose upload needs a missing File is not PUT', async () => {
    const { adapter, session } = harness(
      [{ rowRef: 0, sizeBytes: 10, state: 'awaiting_upload' }],
      { files: new Map() },
    );

    session.retry([0]);
    const snapshot = await until(
      session,
      (s) => s.phase === 'finished' && s.rows.get(0)?.status === 'error',
    );

    expect(snapshot.rows.get(0)?.issue?.code).toBe('FILE_REQUIRED');
    expect(adapter.puts).toEqual([]);
  });

  it('a request-level prepare refusal pauses with a reason; resume continues', async () => {
    let refuse = true;
    const { fake, session } = harness(seeds(2), {
      api: (model) => ({
        ...model.api(),
        prepare: async (batchId, rowRefs, options) => {
          if (refuse) throw new ApiError(429, 'HTTP_ERROR', 'slow down');
          return model.api().prepare(batchId, rowRefs, options);
        },
      }),
    });

    session.start([0, 1]);
    const paused = await until(session, (s) => s.phase === 'paused');
    expect(paused.pauseReason?.code).toBe('RATE_LIMITED');
    expect(statuses(paused)).toEqual({ 0: 'paused', 1: 'paused' });

    refuse = false;
    session.resume();
    const snapshot = await finished(session);

    expect(statuses(snapshot)).toEqual({ 0: 'processing', 1: 'processing' });
    expect(fake.draftsCreated).toBe(2);
  });
});

describe('UploadSession — pause / resume / no duplicates', () => {
  it('pause aborts active PUTs; resume re-prepares the SAME drafts with fresh URLs', async () => {
    const { fake, adapter, session } = harness(seeds(6), {
      adapter: { delayMs: 50 },
    });

    session.start([0, 1, 2, 3, 4, 5]);
    await until(session, (s) => s.activeRowRefs.length > 0);
    session.pause();
    const paused = await until(
      session,
      (s) => s.phase === 'paused' && s.activeRowRefs.length === 0,
    );
    expect(Object.values(statuses(paused))).not.toContain('uploading');
    expect(fake.completeCalls).toEqual([]);

    session.resume();
    const snapshot = await finished(session);

    expect(Object.values(statuses(snapshot))).toEqual(
      Array(6).fill('processing'),
    );
    expect(fake.draftsCreated).toBe(6);
    expect(fake.completeCalls).toHaveLength(6);
    expect(new Set(fake.completeCalls).size).toBe(6);
    expect(adapter.peakInFlight).toBeLessThanOrEqual(UPLOAD_CONCURRENCY);
  });

  it('starting the same rows again never creates a second draft, PUT or completion', async () => {
    const { fake, adapter, session } = harness(seeds(3));

    session.start([0, 1, 2]);
    session.start([0, 1, 2]);
    await finished(session);
    session.start([0, 1, 2]);
    await finished(session);

    expect(fake.draftsCreated).toBe(3);
    expect(adapter.puts).toHaveLength(3);
    expect(fake.completeCalls).toHaveLength(3);
  });
});

describe('UploadSession — review hardening', () => {
  it('a retry run stopped by a network failure parks its rows; Resume retries them (none stuck "preparing")', async () => {
    let offline = true;
    const { fake, session } = harness(
      Array.from({ length: 30 }, (_, rowRef) => ({
        rowRef,
        sizeBytes: 10,
        state: 'failed' as const,
      })),
      {
        api: (model) => ({
          ...model.api(),
          retry: async (batchId, rowRefs, options) => {
            if (offline) throw new TypeError('Failed to fetch');
            return model.api().retry(batchId, rowRefs, options);
          },
        }),
      },
    );

    session.retry(Array.from({ length: 30 }, (_, i) => i));
    const paused = await until(session, (s) => s.phase === 'paused');
    expect(Object.values(statuses(paused))).toEqual(Array(30).fill('paused'));
    expect(paused.pauseReason?.code).toBe('NETWORK_ERROR');

    offline = false;
    session.resume();
    const snapshot = await until(
      session,
      (s) =>
        s.phase === 'finished' &&
        [...s.rows.values()].every((row) => row.status === 'processing'),
    );
    expect(snapshot.rows.size).toBe(30);
    expect(fake.retryCalls.flat().sort((a, b) => a - b)).toEqual(
      Array.from({ length: 30 }, (_, i) => i),
    );
  });

  it('retrying one row while paused resumes the paused rows too', async () => {
    const { fake, session } = harness(
      [...seeds(4), { rowRef: 4, sizeBytes: 10, state: 'failed' }],
      { adapter: { delayMs: 30 } },
    );

    session.start([0, 1, 2, 3]);
    await until(session, (s) => s.activeRowRefs.length > 0);
    session.pause();
    await until(
      session,
      (s) => s.phase === 'paused' && s.activeRowRefs.length === 0,
    );

    session.retry([4]);
    const snapshot = await until(
      session,
      (s) =>
        s.phase === 'finished' &&
        [0, 1, 2, 3, 4].every((r) => s.rows.get(r)?.status === 'processing'),
    );

    expect(snapshot.rows.size).toBe(5);
    expect(fake.completeCalls).toHaveLength(4);
  });

  it('a 429 on retry pauses (rows parked, not failed) and Resume completes the retry', async () => {
    let throttled = true;
    const { fake, session } = harness(
      [{ rowRef: 0, sizeBytes: 10, state: 'failed' }],
      {
        api: (model) => ({
          ...model.api(),
          retry: async (batchId, rowRefs, options) => {
            if (throttled) throw new ApiError(429, 'HTTP_ERROR', 'slow down');
            return model.api().retry(batchId, rowRefs, options);
          },
        }),
      },
    );

    session.retry([0]);
    const paused = await until(session, (s) => s.phase === 'paused');
    expect(paused.pauseReason?.code).toBe('RATE_LIMITED');
    expect(paused.rows.get(0)?.status).toBe('paused');

    throttled = false;
    session.resume();
    const snapshot = await until(
      session,
      (s) => s.phase === 'finished' && s.rows.get(0)?.status === 'processing',
    );
    expect(snapshot.serverStates.get(0)?.state).toBe('processing');
    expect(fake.retryCalls).toEqual([[0]]);
  });

  it('a 429 on prepare stops new work but lets in-flight PUTs finish (never re-uploaded)', async () => {
    let prepares = 0;
    let throttled = true;
    const { fake, adapter, session } = harness(seeds(8), {
      adapter: { delayMs: 30 },
      api: (model) => ({
        ...model.api(),
        prepare: async (batchId, rowRefs, options) => {
          prepares += 1;
          // The second group (and its automatic retries) is throttled.
          if (prepares > 1 && throttled) {
            throw new ApiError(429, 'HTTP_ERROR', 'slow down');
          }
          return model.api().prepare(batchId, rowRefs, options);
        },
      }),
    });

    session.start(seeds(8).map((seed) => seed.rowRef));
    const paused = await until(
      session,
      (s) => s.phase === 'paused' && s.activeRowRefs.length === 0,
    );
    expect(paused.pauseReason?.code).toBe('RATE_LIMITED');
    // The PUTs that were streaming when the 429 landed completed normally.
    const handedOff = [...paused.rows.values()].filter(
      (row) => row.status === 'processing',
    );
    expect(handedOff.length).toBeGreaterThan(0);

    throttled = false;
    session.resume();
    const snapshot = await finished(session);
    expect(Object.values(statuses(snapshot))).toEqual(
      Array(8).fill('processing'),
    );
    const putMediaIds = adapter.puts.map((put) => put.mediaId);
    expect(new Set(putMediaIds).size).toBe(putMediaIds.length);
    expect(putMediaIds).toHaveLength(8);
    expect(fake.draftsCreated).toBe(8);
  });

  it('an operator pause still aborts active PUTs', async () => {
    const { session } = harness(seeds(3), { adapter: { delayMs: 50 } });

    session.start([0, 1, 2]);
    await until(session, (s) => s.activeRowRefs.length > 0);
    session.pause();
    const paused = await until(
      session,
      (s) => s.phase === 'paused' && s.activeRowRefs.length === 0,
    );
    expect([...paused.rows.values()].map((row) => row.status)).toEqual(
      Array(3).fill('paused'),
    );
  });

  it('pause and resume are idempotent', async () => {
    const { fake, session } = harness(seeds(4), { adapter: { delayMs: 20 } });

    session.start([0, 1, 2, 3]);
    await until(session, (s) => s.activeRowRefs.length > 0);
    session.pause();
    session.pause();
    await until(
      session,
      (s) => s.phase === 'paused' && s.activeRowRefs.length === 0,
    );
    session.resume();
    session.resume();
    const snapshot = await finished(session);

    expect(Object.values(statuses(snapshot))).toEqual(
      Array(4).fill('processing'),
    );
    expect(fake.draftsCreated).toBe(4);
    expect(fake.completeCalls).toHaveLength(4);
  });

  it('a dropped connection during a PUT pauses the session instead of failing rows', async () => {
    const { session } = harness(seeds(3), {
      adapter: { dropNext: new Set(['media-1']) },
    });

    session.start([0, 1, 2]);
    const paused = await until(session, (s) => s.phase === 'paused');

    expect(paused.pauseReason?.code).toBe('NETWORK_ERROR');
    expect(
      [...paused.rows.values()].some((row) => row.status === 'error'),
    ).toBe(false);

    session.resume();
    const snapshot = await finished(session);
    expect(Object.values(statuses(snapshot))).toEqual(
      Array(3).fill('processing'),
    );
  });

  it('checks the file BEFORE prepare: a wrong file never creates a draft', async () => {
    const { fake, session } = harness(seeds(1), {
      files: new Map([[0, metadataOnlyFile('EP1.mp4', 7)]]),
    });

    session.start([0]);
    const snapshot = await finished(session);

    expect(snapshot.rows.get(0)?.issue?.code).toBe('FILE_MISMATCH');
    expect(fake.prepareCalls).toEqual([]);
    expect(fake.draftsCreated).toBe(0);
  });

  it('a 401 on complete-upload pauses; Resume confirms without re-uploading', async () => {
    let signedOut = true;
    const { fake, adapter, session } = harness(seeds(1), {
      api: (model) => ({
        ...model.api(),
        complete: async (mediaId) => {
          if (signedOut) throw new ApiError(401, 'INVALID_ACCESS_TOKEN', 'x');
          model.complete(mediaId);
        },
      }),
    });

    session.start([0]);
    const paused = await until(session, (s) => s.phase === 'paused');
    expect(paused.pauseReason?.code).toBe('SESSION_EXPIRED');
    expect(paused.rows.get(0)).toEqual(
      expect.objectContaining({ status: 'paused', uploaded: true }),
    );

    signedOut = false;
    session.resume();
    const snapshot = await finished(session);

    expect(snapshot.rows.get(0)?.status).toBe('processing');
    expect(adapter.puts).toHaveLength(1);
    expect(fake.draftsCreated).toBe(1);
  });
});

describe('UploadSession — scale', () => {
  it('uploads 8,000 rows with bounded concurrency and small prepare groups, reading no file contents', async () => {
    const count = 8000;
    // The production snapshot throttle: React sees a few snapshots per
    // second, not one per state change.
    const { fake, adapter, session } = harness(seeds(count), {
      snapshotThrottleMs: 150,
    });

    const started = performance.now();
    session.start(Array.from({ length: count }, (_, i) => i));
    const snapshot = await finished(session);
    const elapsed = performance.now() - started;

    expect(snapshot.rows.size).toBe(count);
    expect(fake.completeCalls).toHaveLength(count);
    expect(fake.draftsCreated).toBe(count);
    expect(adapter.peakInFlight).toBeLessThanOrEqual(UPLOAD_CONCURRENCY);
    expect(
      Math.max(...fake.prepareCalls.map((call) => call.length)),
    ).toBeLessThanOrEqual(PREPARE_GROUP_SIZE);
    expect(elapsed).toBeLessThan(20_000);
  }, 30_000);
});
