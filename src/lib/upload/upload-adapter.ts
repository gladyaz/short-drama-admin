/**
 * Upload adapter abstraction for the byte-transfer stage of the episode
 * upload flow (11C-A6).
 *
 * `POST /admin/media` (the draft-create call, see `src/lib/api/media-upload.ts`)
 * is a REAL, admin-guarded backend endpoint: it creates a genuine `draft`
 * `Video` row and returns a genuine short-lived presigned PUT URL.
 *
 * Two implementations of the {@link UploadAdapter} interface exist:
 *   - `XhrUploadAdapter` (`./xhr-upload-adapter.ts`, Slice 11L / 11L-A1) — the
 *     REAL adapter, wired as `EpisodeUploadForm`'s default since 11L-A2. It
 *     `PUT`s bytes directly from the browser to R2 via `XMLHttpRequest`
 *     (never `fetch` — the Fetch API has no upload-progress event) and
 *     reports genuine progress via `XMLHttpRequest.upload.onprogress`.
 *   - `MockUploadAdapter` (below) — simulates the same
 *     progress/success/failure/cancel lifecycle entirely client-side,
 *     touching no network primitive. Kept as an injectable seam
 *     (`EpisodeUploadForm`'s `uploadAdapter` prop) so tests can still exercise
 *     deterministic, fast progress/cancel/retry behavior without real timing
 *     or network flakiness.
 *
 * `MockUploadAdapter` deliberately:
 *   - never calls `fetch` / `apiFetch` or any other network primitive, and
 *   - never reads or transfers a single real byte of `file` anywhere
 *     (it only ever reads `file.size`, to compute a plausible `loadedBytes`
 *     figure for the progress UI),
 * so it can never fabricate a real upload, in a test or in a live run of
 * this dashboard.
 */

export interface UploadProgressEvent {
  loadedBytes: number;
  totalBytes: number;
  /** 0-100 inclusive. */
  percent: number;
}

export interface UploadAdapterParams {
  /** The presigned PUT URL returned by `POST /admin/media`'s `upload.url`. */
  url: string;
  file: File;
  /**
   * The `Content-Type` to send on the PUT. MUST equal the type the presigned
   * URL's signature was minted for, or storage rejects the request — the
   * header is part of what the signature covers.
   *
   * Defaults to `video/mp4` (`UPLOAD_CONTENT_TYPE`), the episode-source case
   * this adapter was originally written for. Series cover uploads pass their
   * own image MIME type here, since `POST /admin/series/:id/cover` signs with
   * whichever of `image/jpeg`/`image/png`/`image/webp` was declared.
   */
  contentType?: string;
  onProgress?: (event: UploadProgressEvent) => void;
  /** Aborting this signal cancels the transfer; `upload()` then rejects with {@link UploadCancelledError}. */
  signal?: AbortSignal;
}

/**
 * Byte-transfer adapter for a presigned PUT upload. `upload()` resolves once
 * the transfer completes, or rejects — with {@link UploadCancelledError} if
 * `signal` was aborted before completion, or another error for a failed
 * transfer.
 */
export interface UploadAdapter {
  upload(params: UploadAdapterParams): Promise<void>;
}

export class UploadCancelledError extends Error {
  constructor() {
    super('Upload cancelled — no bytes were transferred.');
    this.name = 'UploadCancelledError';
    Object.setPrototypeOf(this, UploadCancelledError.prototype);
  }
}

export class MockUploadFailedError extends Error {
  constructor() {
    super(
      'Simulated upload failure (mock adapter) — no bytes were transferred.',
    );
    this.name = 'MockUploadFailedError';
    Object.setPrototypeOf(this, MockUploadFailedError.prototype);
  }
}

/** Default number of progress ticks from 0% to 100% (inclusive of the final tick). */
export const MOCK_UPLOAD_DEFAULT_STEPS = 5;
/** Default delay (ms) between progress ticks. */
export const MOCK_UPLOAD_DEFAULT_STEP_DELAY_MS = 150;

export interface MockUploadAdapterOptions {
  /** Number of progress ticks. Lower this in tests for fast, deterministic runs. */
  steps?: number;
  /** Delay (ms) between ticks. Lower this (e.g. to 1-20) in tests. */
  stepDelayMs?: number;
}

/**
 * Resolves after `ms`, or rejects immediately with {@link UploadCancelledError}
 * the moment `signal` is aborted (including if it is already aborted when
 * called) — this is what lets `MockUploadAdapter.upload()` stop promptly on
 * cancel rather than waiting out the remainder of the current tick.
 */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadCancelledError());
      return;
    }

    const timeoutId = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort(): void {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onAbort);
      reject(new UploadCancelledError());
    }

    signal?.addEventListener('abort', onAbort);
  });
}

/**
 * Simulates the byte-transfer stage of a presigned PUT upload: progress
 * advances from 0% to 100% over `steps` ticks, `stepDelayMs` apart in real
 * time. Supports cancellation via `AbortSignal` and a one-shot forced
 * failure (`simulateFailureOnce`) so a failure-then-retry flow can be
 * exercised deterministically.
 */
export class MockUploadAdapter implements UploadAdapter {
  private readonly steps: number;
  private readonly stepDelayMs: number;
  private failNextAttempt = false;

  constructor(options: MockUploadAdapterOptions = {}) {
    this.steps = options.steps ?? MOCK_UPLOAD_DEFAULT_STEPS;
    this.stepDelayMs = options.stepDelayMs ?? MOCK_UPLOAD_DEFAULT_STEP_DELAY_MS;
  }

  /**
   * Test/demo hook: makes the *next* `upload()` call fail partway through,
   * once, then reverts to succeeding on subsequent calls — lets a
   * failure-then-retry flow be exercised deterministically (see
   * `EpisodeUploadForm`'s Retry action, which simply calls `upload()`
   * again).
   */
  simulateFailureOnce(): void {
    this.failNextAttempt = true;
  }

  async upload({
    url,
    file,
    onProgress,
    signal,
  }: UploadAdapterParams): Promise<void> {
    // Accepted for interface parity with a real presigned-PUT adapter;
    // deliberately never dereferenced over the network by this mock.
    void url;

    const shouldFail = this.failNextAttempt;
    this.failNextAttempt = false;
    const failAtStep = Math.max(1, Math.ceil(this.steps / 2));
    const totalBytes = file.size;

    for (let step = 1; step <= this.steps; step += 1) {
      // Sequential ticks are the point here: each one must observe the
      // latest abort state before the next one starts.
      await delay(this.stepDelayMs, signal);

      const percent = Math.round((step / this.steps) * 100);
      const loadedBytes = Math.round((percent / 100) * totalBytes);
      onProgress?.({ loadedBytes, totalBytes, percent });

      if (shouldFail && step === failAtStep) {
        throw new MockUploadFailedError();
      }
    }
  }
}
