import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  UploadCancelledError,
  type UploadProgressEvent,
} from './upload-adapter';
import {
  UPLOAD_CONTENT_TYPE,
  UPLOAD_TIMEOUT_MS,
  UploadFailedError,
  UploadNetworkError,
  UploadTimeoutError,
  XhrUploadAdapter,
} from './xhr-upload-adapter';

/**
 * `XhrUploadAdapter` (Slice 11L, work unit 11L-A1) is the REAL byte-transfer
 * stage of the upload flow: it `PUT`s `file` directly to the presigned URL
 * via `XMLHttpRequest`.
 *
 * These unit tests drive it against a hand-rolled fake `XMLHttpRequest`
 * (installed via `vi.stubGlobal`) rather than MSW's node XHR interceptor.
 * That is a deliberate choice, not a shortcut: `@mswjs/interceptors`'
 * XMLHttpRequest support (a) has no `abort()` handling at all (calling
 * `xhr.abort()` on a request it is mock-resolving is a silent no-op in this
 * environment), and (b) converts a jsdom `File`/`Blob` request body into a
 * `fetch` `Request` using Node's OWN `Blob` implementation for its
 * duck-typing check — a different realm than jsdom's `File`/`Blob` global —
 * so the body ends up coerced to the string `"[object File]"` instead of the
 * real bytes. Neither is a defect in this adapter (a real browser has no
 * such realm split, and `xhr.abort()` works exactly as specified); they are
 * environment-specific gaps in the test double. The fake below drives every
 * `XMLHttpRequest` event this adapter listens to directly and
 * deterministically, so the adapter's own contract — success only on 2xx,
 * rejection (never a resolve) on failure, real abort wiring, and progress
 * mapping — is verified without depending on that interop gap.
 *
 * The end-to-end "does the component's default adapter actually issue a
 * real PUT to the real presigned URL" proof still lives at the component
 * level (`EpisodeUploadForm.test.tsx`), driven through MSW — the parts of
 * MSW's XHR support that DO work correctly (method, URL, headers, non-2xx
 * and network-error responses) are exactly what that suite asserts on.
 */

class FakeXhrUpload extends EventTarget {
  onprogress: ((event: ProgressEvent) => void) | null = null;
}

class FakeXMLHttpRequest extends EventTarget {
  static instances: FakeXMLHttpRequest[] = [];

  method: string | null = null;
  url: string | null = null;
  status = 0;
  timeout = 0;
  readonly requestHeaders = new Map<string, string>();
  readonly upload = new FakeXhrUpload();
  sentBody: unknown;
  aborted = false;

  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;

  constructor() {
    super();
    FakeXMLHttpRequest.instances.push(this);
  }

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string): void {
    this.requestHeaders.set(name, value);
  }

  send(body: unknown): void {
    this.sentBody = body;
  }

  abort(): void {
    this.aborted = true;
    this.onabort?.();
  }

  /** Test helper: simulates the server responding with `status`. */
  respond(status: number): void {
    this.status = status;
    this.onload?.();
  }

  /** Test helper: simulates a network-level failure. */
  fail(): void {
    this.onerror?.();
  }

  /** Test helper: simulates the browser deciding `timeout` ms have elapsed with no further activity. */
  timeOut(): void {
    this.ontimeout?.();
  }

  /** Test helper: simulates an `xhr.upload` progress tick. */
  emitProgress(loaded: number, total: number, lengthComputable = true): void {
    this.upload.onprogress?.({
      loaded,
      total,
      lengthComputable,
    } as ProgressEvent);
  }
}

function latestXhr(): FakeXMLHttpRequest {
  const instance = FakeXMLHttpRequest.instances.at(-1);
  if (!instance) {
    throw new Error('No FakeXMLHttpRequest was constructed.');
  }
  return instance;
}

function makeFile(sizeBytes: number, name = 'episode.mp4'): File {
  return new File([new Uint8Array(sizeBytes)], name, { type: 'video/mp4' });
}

const PRESIGNED_URL = 'https://mock-r2.example.test/put/xhr-adapter-1';

describe('XhrUploadAdapter', () => {
  beforeEach(() => {
    FakeXMLHttpRequest.instances = [];
    vi.stubGlobal('XMLHttpRequest', FakeXMLHttpRequest);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens a PUT to the presigned URL, sets Content-Type: video/mp4, and sends the file as the body', () => {
    const adapter = new XhrUploadAdapter();
    const file = makeFile(2048);

    void adapter.upload({ url: PRESIGNED_URL, file });
    const xhr = latestXhr();

    expect(FakeXMLHttpRequest.instances).toHaveLength(1);
    expect(xhr.method).toBe('PUT');
    expect(xhr.url).toBe(PRESIGNED_URL);
    expect(xhr.requestHeaders.get('Content-Type')).toBe(UPLOAD_CONTENT_TYPE);
    // Reference equality — the exact `File` selected in the form, never a
    // copy, wrapper, or re-encoded value.
    expect(xhr.sentBody).toBe(file);
  });

  it('sends a caller-supplied Content-Type instead of the default', () => {
    // Load-bearing, not cosmetic: the presigned URL's signature COVERS this
    // header. A series cover is signed for its image type, so hardcoding the
    // video default here would make every real poster PUT fail with
    // SignatureDoesNotMatch. Asserted on the wire, not on the argument.
    const adapter = new XhrUploadAdapter();

    void adapter.upload({
      url: PRESIGNED_URL,
      file: makeFile(2048),
      contentType: 'image/webp',
    });

    expect(latestXhr().requestHeaders.get('Content-Type')).toBe('image/webp');
  });

  it('resolves once the PUT genuinely completes with a 2xx status', async () => {
    const adapter = new XhrUploadAdapter();
    const uploadPromise = adapter.upload({
      url: PRESIGNED_URL,
      file: makeFile(10),
    });

    latestXhr().respond(200);

    await expect(uploadPromise).resolves.toBeUndefined();
  });

  it('reports progress events mapped to loadedBytes/totalBytes/percent, ignoring non-length-computable ticks', async () => {
    const adapter = new XhrUploadAdapter();
    const events: UploadProgressEvent[] = [];
    const uploadPromise = adapter.upload({
      url: PRESIGNED_URL,
      file: makeFile(4096),
      onProgress: (event) => events.push(event),
    });
    const xhr = latestXhr();

    xhr.emitProgress(10, 0, false);
    xhr.emitProgress(1024, 4096);
    xhr.emitProgress(4096, 4096);
    xhr.respond(200);
    await uploadPromise;

    expect(events).toEqual([
      { loadedBytes: 1024, totalBytes: 4096, percent: 25 },
      { loadedBytes: 4096, totalBytes: 4096, percent: 100 },
    ]);
  });

  it('rejects with UploadFailedError (carrying the status) on a non-2xx response, and never resolves', async () => {
    const adapter = new XhrUploadAdapter();
    const uploadPromise = adapter.upload({
      url: PRESIGNED_URL,
      file: makeFile(10),
    });

    latestXhr().respond(403);

    await expect(uploadPromise).rejects.toBeInstanceOf(UploadFailedError);
    await expect(uploadPromise).rejects.toMatchObject({ status: 403 });
  });

  it('rejects with UploadNetworkError on a network-level failure, and never resolves', async () => {
    const adapter = new XhrUploadAdapter();
    const uploadPromise = adapter.upload({
      url: PRESIGNED_URL,
      file: makeFile(10),
    });

    latestXhr().fail();

    await expect(uploadPromise).rejects.toBeInstanceOf(UploadNetworkError);
  });

  it('sets xhr.timeout to UPLOAD_TIMEOUT_MS and rejects with UploadTimeoutError (never resolving) on a stalled connection', async () => {
    const adapter = new XhrUploadAdapter();
    const uploadPromise = adapter.upload({
      url: PRESIGNED_URL,
      file: makeFile(10),
    });
    const xhr = latestXhr();

    expect(xhr.timeout).toBe(UPLOAD_TIMEOUT_MS);

    xhr.timeOut();

    await expect(uploadPromise).rejects.toBeInstanceOf(UploadTimeoutError);
  });

  it('aborting the signal mid-flight calls xhr.abort() and rejects with UploadCancelledError', async () => {
    const adapter = new XhrUploadAdapter();
    const controller = new AbortController();
    const uploadPromise = adapter.upload({
      url: PRESIGNED_URL,
      file: makeFile(10),
      signal: controller.signal,
    });
    const xhr = latestXhr();

    controller.abort();

    expect(xhr.aborted).toBe(true);
    await expect(uploadPromise).rejects.toBeInstanceOf(UploadCancelledError);
  });

  it('rejects immediately with UploadCancelledError when the signal is already aborted, constructing no XMLHttpRequest at all', async () => {
    const adapter = new XhrUploadAdapter();
    const controller = new AbortController();
    controller.abort();

    await expect(
      adapter.upload({
        url: PRESIGNED_URL,
        file: makeFile(10),
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(UploadCancelledError);
    expect(FakeXMLHttpRequest.instances).toHaveLength(0);
  });
});
