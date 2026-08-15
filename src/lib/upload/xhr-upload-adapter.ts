import {
  UploadCancelledError,
  type UploadAdapter,
  type UploadAdapterParams,
} from './upload-adapter';

/**
 * Real byte-transfer adapter (Slice 11L, work unit 11L-A1).
 *
 * `PUT`s `params.file` directly to the presigned R2 URL returned by
 * `POST /admin/media`'s `upload.url`, using `XMLHttpRequest` — deliberately
 * NOT `fetch`, because the Fetch API has no upload-progress event and
 * reporting progress is a hard requirement of this adapter.
 *
 * The bytes travel browser -> R2 directly: this adapter never routes them
 * through the backend, and it never dereferences `params.url` into a log
 * statement, an error message, or anywhere else observable — only `fetch`/
 * `XMLHttpRequest` itself ever sees it, exactly like every other presigned
 * URL in this codebase.
 *
 * `upload()` resolves ONLY once the PUT has genuinely completed with a 2xx
 * status — callers (see `EpisodeUploadForm`) treat a resolved promise as
 * "the bytes are now in R2", so this must never resolve on a non-2xx status
 * or a network-level failure. It rejects with:
 *   - {@link UploadCancelledError} if `signal` is (or becomes) aborted;
 *   - {@link UploadFailedError} for a non-2xx response;
 *   - {@link UploadNetworkError} for a network-level failure (`xhr.onerror`);
 *   - {@link UploadTimeoutError} if the transfer stalls past
 *     {@link UPLOAD_TIMEOUT_MS} (`xhr.ontimeout`) — without this, a
 *     half-open/stalled connection would leave the promise permanently
 *     unsettled and pin the caller's UI in an "uploading" state forever.
 */

/** The one content type the presigned URL's signature is bound to (see the backend's `ALLOWED_UPLOAD_CONTENT_TYPES`). Sent as the `Content-Type` header on every PUT — a mismatch here makes R2 reject the request, since the header is part of what the signature covers. */
export const UPLOAD_CONTENT_TYPE = 'video/mp4';

const HTTP_STATUS_OK_MIN = 200;
const HTTP_STATUS_OK_MAX = 300;

/**
 * How long a single PUT may run before it is treated as stalled. Source
 * video files can legitimately be large (up to `MAX_UPLOAD_BYTES`, ~2 GiB)
 * on a slow connection, so this is deliberately generous — its job is only
 * to catch a genuinely stalled/half-open connection (one that never fires
 * `onprogress`, `onload`, or `onerror` again), not to police upload speed.
 * Per the XHR spec, `xhr.timeout` measures wall-clock time from `send()`, NOT
 * idle time since the last byte — so this must stay generous enough for a
 * real, slow, but still-progressing upload to finish inside it rather than
 * being cut off mid-transfer.
 */
export const UPLOAD_TIMEOUT_MS = 30 * 60 * 1000;

export class UploadFailedError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(
      `Upload failed: storage responded with HTTP ${status}. No bytes were confirmed transferred.`,
    );
    this.name = 'UploadFailedError';
    this.status = status;
    Object.setPrototypeOf(this, UploadFailedError.prototype);
  }
}

export class UploadNetworkError extends Error {
  constructor() {
    super(
      'Upload failed due to a network error. No bytes were confirmed transferred.',
    );
    this.name = 'UploadNetworkError';
    Object.setPrototypeOf(this, UploadNetworkError.prototype);
  }
}

export class UploadTimeoutError extends Error {
  constructor() {
    super(
      'Upload timed out — the connection stalled. No bytes were confirmed transferred.',
    );
    this.name = 'UploadTimeoutError';
    Object.setPrototypeOf(this, UploadTimeoutError.prototype);
  }
}

function isSuccessStatus(status: number): boolean {
  return status >= HTTP_STATUS_OK_MIN && status < HTTP_STATUS_OK_MAX;
}

export class XhrUploadAdapter implements UploadAdapter {
  upload({
    url,
    file,
    contentType = UPLOAD_CONTENT_TYPE,
    onProgress,
    signal,
  }: UploadAdapterParams): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new UploadCancelledError());
        return;
      }

      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url, true);
      xhr.setRequestHeader('Content-Type', contentType);
      xhr.timeout = UPLOAD_TIMEOUT_MS;

      function detachAbortListener(): void {
        signal?.removeEventListener('abort', onAbort);
      }

      function onAbort(): void {
        // `xhr.abort()` triggers `xhr.onabort` below, which does the actual
        // reject — this listener only needs to request the abort.
        xhr.abort();
      }

      xhr.upload.onprogress = (event: ProgressEvent) => {
        if (!event.lengthComputable || event.total <= 0) {
          return;
        }
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress?.({
          loadedBytes: event.loaded,
          totalBytes: event.total,
          percent,
        });
      };

      xhr.onload = () => {
        detachAbortListener();
        if (isSuccessStatus(xhr.status)) {
          resolve();
        } else {
          reject(new UploadFailedError(xhr.status));
        }
      };

      xhr.onerror = () => {
        detachAbortListener();
        reject(new UploadNetworkError());
      };

      xhr.ontimeout = () => {
        detachAbortListener();
        reject(new UploadTimeoutError());
      };

      xhr.onabort = () => {
        detachAbortListener();
        reject(new UploadCancelledError());
      };

      signal?.addEventListener('abort', onAbort);

      // `file` (a `File`/`Blob`) is sent as the raw request body — the exact
      // bytes PUT to R2, never wrapped, re-encoded, or routed elsewhere.
      xhr.send(file);
    });
  }
}
