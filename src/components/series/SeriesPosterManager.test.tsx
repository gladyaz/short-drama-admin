import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessTokenProvider, type SeriesWithCoverDto } from '../../lib/api';
import {
  UploadCancelledError,
  type UploadAdapter,
  type UploadAdapterParams,
} from '../../lib/upload/upload-adapter';
import { UploadNetworkError } from '../../lib/upload/xhr-upload-adapter';
import { ADMIN_ACCESS_TOKEN } from '../../test/handlers';
import { server } from '../../test/server';
import { SeriesPosterManager } from './SeriesPosterManager';

/**
 * The real three-step contract (backend `3190d93`):
 *   POST /admin/series/:id/cover           -> { upload: { url, key, expiresAt } }
 *   PUT  <upload.url>                      -> bytes straight to storage
 *   POST /admin/series/:id/cover/complete  -> verified, persists, returns DTO
 *
 * The HTTP boundary is mocked (MSW) and the byte transfer is an injected
 * adapter double, but the ORDER, the payloads, and the failure semantics under
 * test are the production ones — nothing here fakes a success the component
 * would not really have produced.
 */

const PRESIGNED_URL = 'https://storage.example/put?sig=1';
const SERVER_KEY = 'admin-series/series-alpha/cover/k1';
const SAVED_COVER_URL = 'https://storage.example/saved.jpg?signed=1';
const NEW_COVER_URL = 'https://storage.example/new.jpg?signed=1';

const SERIES_NO_COVER: SeriesWithCoverDto = {
  id: 'series-alpha',
  title: 'Alpha Beginnings',
  coverImageKey: null,
  coverUrl: null,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  archivedAt: null,
};

const SERIES_WITH_COVER: SeriesWithCoverDto = {
  ...SERIES_NO_COVER,
  coverImageKey: 'admin-series/series-alpha/cover/old',
  coverUrl: SAVED_COVER_URL,
};

function imageFile(name = 'poster.png', type = 'image/png', size = 2048): File {
  const file = new File(['bytes'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

/** Records what the byte transfer was asked to do, and lets tests fail it. */
class AdapterSpy implements UploadAdapter {
  calls: UploadAdapterParams[] = [];
  private failWith: Error | null = null;

  failNext(error: Error): void {
    this.failWith = error;
  }

  async upload(params: UploadAdapterParams): Promise<void> {
    this.calls.push(params);
    params.onProgress?.({ loadedBytes: 1, totalBytes: 2, percent: 50 });
    if (this.failWith) {
      const error = this.failWith;
      this.failWith = null;
      throw error;
    }
  }
}

function renderManager(
  series: SeriesWithCoverDto,
  adapter: UploadAdapter,
  onCoverChanged = vi.fn(),
) {
  const result = render(
    <SeriesPosterManager
      series={series}
      onCoverChanged={onCoverChanged}
      uploadAdapter={adapter}
    />,
  );
  return { ...result, onCoverChanged };
}

/**
 * jsdom implements neither `URL.createObjectURL` nor `revokeObjectURL`, so
 * they are installed here as tracked stubs. That is not just a shim: the
 * created/revoked ledgers are what make the object-URL LIFECYCLE assertable,
 * which matters because a leaked blob URL pins its file in memory for the
 * lifetime of the document.
 */
let createdObjectUrls: string[] = [];
let revokedObjectUrls: string[] = [];
let objectUrlSeq = 0;

beforeEach(() => {
  createdObjectUrls = [];
  revokedObjectUrls = [];
  objectUrlSeq = 0;
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn(() => {
      objectUrlSeq += 1;
      const url = `blob:mock/${objectUrlSeq}`;
      createdObjectUrls.push(url);
      return url;
    }),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn((url: string) => {
      revokedObjectUrls.push(url);
    }),
  });
});

// Deliberately NOT torn down: React Testing Library's auto-cleanup unmounts
// components in its own `afterEach`, which runs the effect cleanup that calls
// `revokeObjectURL`. Removing the stub first would make that throw. jsdom
// provides no native implementation to restore, and each `beforeEach` above
// installs a fresh pair with empty ledgers.

/**
 * The file picker and the commit button deliberately have DIFFERENT
 * accessible names ("Choose an image" vs "Upload poster"), so a screen-reader
 * user can tell "pick a file" from "commit the upload". These helpers use the
 * real names rather than a loose /poster/i match, so a regression back to two
 * identically-named controls would fail here.
 */
function selectFile(file: File): void {
  fireEvent.change(screen.getByLabelText(/choose an? (replacement )?image/i), {
    target: { files: [file] },
  });
}

function clickUpload(): void {
  fireEvent.click(
    screen.getByRole('button', { name: /^(upload|replace) poster$/i }),
  );
}

describe('SeriesPosterManager', () => {
  let presignCalls: unknown[];
  let completeCalls: unknown[];

  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
    presignCalls = [];
    completeCalls = [];

    server.use(
      http.post('*/admin/series/:id/cover', async ({ request }) => {
        presignCalls.push(await request.json());
        return HttpResponse.json(
          {
            upload: {
              url: PRESIGNED_URL,
              key: SERVER_KEY,
              expiresAt: '2026-08-15T00:15:00.000Z',
            },
          },
          { status: 201 },
        );
      }),
      http.post('*/admin/series/:id/cover/complete', async ({ request }) => {
        completeCalls.push(await request.json());
        return HttpResponse.json(
          {
            ...SERIES_NO_COVER,
            coverImageKey: SERVER_KEY,
            coverUrl: NEW_COVER_URL,
          },
          { status: 200 },
        );
      }),
    );
  });

  afterEach(() => {
    setAccessTokenProvider(null);
    vi.restoreAllMocks();
  });

  it("sends the file's real MIME type and byte size to presign-init", async () => {
    renderManager(SERIES_NO_COVER, new AdapterSpy());

    selectFile(imageFile('poster.webp', 'image/webp', 4096));
    clickUpload();

    await waitFor(() => expect(presignCalls).toHaveLength(1));
    expect(presignCalls[0]).toEqual({
      contentType: 'image/webp',
      sizeBytes: 4096,
    });
  });

  it('PUTs to the server-issued URL, with the signed content type, and echoes the server key back', async () => {
    const adapter = new AdapterSpy();
    renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile('poster.png', 'image/png'));
    clickUpload();

    await waitFor(() => expect(adapter.calls).toHaveLength(1));
    expect(adapter.calls[0]?.url).toBe(PRESIGNED_URL);
    expect(adapter.calls[0]?.contentType).toBe('image/png');
    await waitFor(() => expect(completeCalls).toHaveLength(1));
    expect(completeCalls[0]).toEqual({ key: SERVER_KEY });
  });

  it('calls complete only AFTER the byte transfer resolves', async () => {
    const order: string[] = [];
    const adapter: UploadAdapter = {
      upload: async () => {
        order.push('put');
      },
    };
    server.use(
      http.post('*/admin/series/:id/cover/complete', () => {
        order.push('complete');
        return HttpResponse.json(
          { ...SERIES_NO_COVER, coverUrl: NEW_COVER_URL },
          { status: 200 },
        );
      }),
    );
    renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile());
    clickUpload();

    await waitFor(() => expect(order).toEqual(['put', 'complete']));
  });

  it('reports the authoritative series from complete, and drops the local preview', async () => {
    const { onCoverChanged } = renderManager(SERIES_NO_COVER, new AdapterSpy());

    selectFile(imageFile());
    clickUpload();

    await waitFor(() => expect(onCoverChanged).toHaveBeenCalledTimes(1));
    expect(onCoverChanged.mock.calls[0]?.[0]).toMatchObject({
      coverImageKey: SERVER_KEY,
      coverUrl: NEW_COVER_URL,
    });
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /^upload poster$/i }),
      ).not.toBeInTheDocument(),
    );
  });

  it('never PUTs when presign-init fails', async () => {
    server.use(
      http.post('*/admin/series/:id/cover', () =>
        HttpResponse.json(
          {
            statusCode: 404,
            code: 'SERIES_NOT_FOUND',
            message: 'Series not found',
          },
          { status: 404 },
        ),
      ),
    );
    const adapter = new AdapterSpy();
    const { onCoverChanged } = renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile());
    clickUpload();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /no longer exists/i,
    );
    expect(adapter.calls).toHaveLength(0);
    expect(completeCalls).toHaveLength(0);
    expect(onCoverChanged).not.toHaveBeenCalled();
  });

  it('never calls complete when the byte transfer fails', async () => {
    const adapter = new AdapterSpy();
    adapter.failNext(new UploadNetworkError());
    const { onCoverChanged } = renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile());
    clickUpload();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /network problem/i,
    );
    expect(completeCalls).toHaveLength(0);
    expect(onCoverChanged).not.toHaveBeenCalled();
  });

  it('does not claim success when complete fails verification', async () => {
    server.use(
      http.post('*/admin/series/:id/cover/complete', () =>
        HttpResponse.json(
          {
            statusCode: 409,
            code: 'SERIES_COVER_CONTENT_TYPE_NOT_ALLOWED',
            message: 'bad type',
          },
          { status: 409 },
        ),
      ),
    );
    const { onCoverChanged } = renderManager(SERIES_NO_COVER, new AdapterSpy());

    selectFile(imageFile());
    clickUpload();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /not a JPG, PNG, or WebP/i,
    );
    expect(onCoverChanged).not.toHaveBeenCalled();
  });

  it('rejects an unsupported file locally, issuing no request at all', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const adapter = new AdapterSpy();
    renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile('logo.svg', 'image/svg+xml'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /JPG, PNG, or WebP/i,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(adapter.calls).toHaveLength(0);
    expect(
      screen.queryByRole('button', { name: /^upload poster$/i }),
    ).not.toBeInTheDocument();
  });

  it('shows a local preview of the selected file before anything is uploaded', () => {
    const { container } = renderManager(SERIES_NO_COVER, new AdapterSpy());

    selectFile(imageFile());

    const image = container.querySelector('img');
    expect(image?.getAttribute('src')).toMatch(/^blob:/);
    expect(screen.getByTestId('poster-status')).toHaveTextContent(
      /not saved yet/i,
    );
  });
});

/**
 * An adapter that parks mid-transfer, so the `uploading` phase is actually
 * observable. Without this the flow resolves in one microtask and the state an
 * admin spends the most real time looking at is never asserted.
 */
class DeferredAdapter implements UploadAdapter {
  started = false;
  aborted = false;
  private resolveUpload: (() => void) | null = null;
  private rejectUpload: ((error: Error) => void) | null = null;
  private lastParams: UploadAdapterParams | null = null;

  upload(params: UploadAdapterParams): Promise<void> {
    this.started = true;
    this.lastParams = params;
    params.onProgress?.({ loadedBytes: 42, totalBytes: 100, percent: 42 });
    params.signal?.addEventListener('abort', () => {
      this.aborted = true;
      this.rejectUpload?.(new UploadCancelledError());
    });
    return new Promise<void>((resolve, reject) => {
      this.resolveUpload = resolve;
      this.rejectUpload = reject;
    });
  }

  finish(): void {
    this.resolveUpload?.();
  }

  get signalledContentType(): string | undefined {
    return this.lastParams?.contentType;
  }
}

describe('SeriesPosterManager in-flight state', () => {
  let completeCalls: number;

  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
    completeCalls = 0;
    server.use(
      http.post('*/admin/series/:id/cover', () =>
        HttpResponse.json(
          {
            upload: {
              url: PRESIGNED_URL,
              key: SERVER_KEY,
              expiresAt: '2026-08-15T00:15:00.000Z',
            },
          },
          { status: 201 },
        ),
      ),
      http.post('*/admin/series/:id/cover/complete', () => {
        completeCalls += 1;
        return HttpResponse.json(
          {
            ...SERIES_NO_COVER,
            coverImageKey: SERVER_KEY,
            coverUrl: NEW_COVER_URL,
          },
          { status: 200 },
        );
      }),
    );
  });

  afterEach(() => setAccessTokenProvider(null));

  it('shows real progress on a progressbar OUTSIDE the polite live region', async () => {
    const adapter = new DeferredAdapter();
    renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile());
    clickUpload();

    const bar = await screen.findByRole('progressbar', {
      name: /poster upload progress/i,
    });
    expect(bar).toHaveAttribute('aria-valuenow', '42');
    // The percentage must not sit inside `aria-live`, or every tick would be
    // announced. The live region carries the phase only.
    expect(screen.getByTestId('poster-status')).not.toHaveTextContent(/42/);
    expect(screen.getByTestId('poster-status')).toHaveTextContent(
      /uploading the image/i,
    );
  });

  it('disables the picker and the commit button while the transfer runs', async () => {
    const adapter = new DeferredAdapter();
    renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile());
    clickUpload();

    await screen.findByRole('progressbar');
    expect(screen.getByLabelText(/choose an image/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: /uploading/i })).toBeDisabled();
  });

  it('keeps Cancel live during the transfer and genuinely aborts it', async () => {
    const adapter = new DeferredAdapter();
    const { onCoverChanged } = renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile());
    clickUpload();
    await screen.findByRole('progressbar');

    const cancel = screen.getByRole('button', { name: /cancel upload/i });
    expect(cancel).toBeEnabled();
    fireEvent.click(cancel);

    // The PUT is really aborted, and a cancelled transfer must never complete.
    await waitFor(() => expect(adapter.aborted).toBe(true));
    await waitFor(() =>
      expect(screen.getByTestId('poster-status')).toHaveTextContent(
        /no poster saved/i,
      ),
    );
    expect(completeCalls).toBe(0);
    expect(onCoverChanged).not.toHaveBeenCalled();
    // A cancel the operator asked for is not an error to apologise for.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('confirms the save in words once complete succeeds', async () => {
    const adapter = new DeferredAdapter();
    renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile());
    clickUpload();
    await screen.findByRole('progressbar');
    adapter.finish();

    await waitFor(() =>
      expect(screen.getByTestId('poster-status')).toHaveTextContent(
        /poster saved/i,
      ),
    );
  });

  it('aborts the in-flight transfer, and never completes, if the panel unmounts', async () => {
    const adapter = new DeferredAdapter();
    const { unmount, onCoverChanged } = renderManager(SERIES_NO_COVER, adapter);

    selectFile(imageFile());
    clickUpload();
    await screen.findByRole('progressbar');

    unmount();

    await waitFor(() => expect(adapter.aborted).toBe(true));
    expect(completeCalls).toBe(0);
    expect(onCoverChanged).not.toHaveBeenCalled();
  });
});

describe('SeriesPosterManager preview lifecycle', () => {
  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
    server.use(
      http.post('*/admin/series/:id/cover', () =>
        HttpResponse.json(
          {
            upload: {
              url: PRESIGNED_URL,
              key: SERVER_KEY,
              expiresAt: '2026-08-15T00:15:00.000Z',
            },
          },
          { status: 201 },
        ),
      ),
      http.post('*/admin/series/:id/cover/complete', () =>
        HttpResponse.json(
          {
            ...SERIES_NO_COVER,
            coverImageKey: SERVER_KEY,
            coverUrl: NEW_COVER_URL,
          },
          { status: 200 },
        ),
      ),
    );
  });

  afterEach(() => setAccessTokenProvider(null));

  it('revokes the previous object URL when a different file is selected', async () => {
    renderManager(SERIES_NO_COVER, new AdapterSpy());

    selectFile(imageFile('first.png'));
    selectFile(imageFile('second.png'));

    await waitFor(() => expect(createdObjectUrls).toHaveLength(2));
    // The first blob must not outlive its replacement.
    expect(revokedObjectUrls).toContain(createdObjectUrls[0]);
    expect(revokedObjectUrls).not.toContain(createdObjectUrls[1]);
  });

  it('revokes the object URL on unmount', () => {
    const { unmount } = renderManager(SERIES_NO_COVER, new AdapterSpy());

    selectFile(imageFile());
    expect(createdObjectUrls).toHaveLength(1);

    unmount();

    expect(revokedObjectUrls).toContain(createdObjectUrls[0]);
  });

  it('revokes the preview once the server cover becomes authoritative', async () => {
    renderManager(SERIES_NO_COVER, new AdapterSpy());

    selectFile(imageFile());
    clickUpload();

    await waitFor(() =>
      expect(revokedObjectUrls).toContain(createdObjectUrls[0]),
    );
  });

  it('revokes the preview when the pending selection is cancelled', async () => {
    renderManager(SERIES_NO_COVER, new AdapterSpy());

    selectFile(imageFile());
    fireEvent.click(
      screen.getByRole('button', { name: /cancel poster upload/i }),
    );

    await waitFor(() =>
      expect(revokedObjectUrls).toContain(createdObjectUrls[0]),
    );
  });
});

describe('SeriesPosterManager replace semantics', () => {
  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
    server.use(
      http.post('*/admin/series/:id/cover', () =>
        HttpResponse.json(
          {
            upload: {
              url: PRESIGNED_URL,
              key: SERVER_KEY,
              expiresAt: '2026-08-15T00:15:00.000Z',
            },
          },
          { status: 201 },
        ),
      ),
    );
  });

  afterEach(() => setAccessTokenProvider(null));

  it('names the action Replace, and says the saved poster has not changed yet', () => {
    renderManager(SERIES_WITH_COVER, new AdapterSpy());

    expect(
      screen.getByLabelText(/choose a replacement image/i),
    ).toBeInTheDocument();

    selectFile(imageFile());

    expect(
      screen.getByRole('button', { name: /^replace poster$/i }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('poster-status')).toHaveTextContent(
      /saved poster has not changed yet/i,
    );
  });

  it('keeps the saved cover authoritative when a replacement fails', async () => {
    server.use(
      http.post('*/admin/series/:id/cover/complete', () =>
        HttpResponse.json(
          {
            statusCode: 400,
            code: 'MEDIA_FILE_NOT_FOUND',
            message: 'missing',
          },
          { status: 400 },
        ),
      ),
    );
    const { onCoverChanged } = renderManager(
      SERIES_WITH_COVER,
      new AdapterSpy(),
    );

    selectFile(imageFile());
    clickUpload();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /saved poster is unchanged/i,
    );
    // Nothing was reported upward, so the parent's cached row still holds the
    // old cover — the saved poster is untouched.
    expect(onCoverChanged).not.toHaveBeenCalled();
  });

  it('handles a superseded key explicitly, without claiming success or replaying it', async () => {
    let completeCount = 0;
    server.use(
      http.post('*/admin/series/:id/cover/complete', () => {
        completeCount += 1;
        return HttpResponse.json(
          {
            statusCode: 409,
            code: 'SERIES_COVER_KEY_SUPERSEDED',
            message: 'superseded',
          },
          { status: 409 },
        );
      }),
    );
    const { onCoverChanged } = renderManager(
      SERIES_WITH_COVER,
      new AdapterSpy(),
    );

    selectFile(imageFile());
    clickUpload();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /newer poster selection replaced this upload/i,
    );
    expect(onCoverChanged).not.toHaveBeenCalled();
    // Exactly one attempt: a stale key must never be auto-replayed.
    expect(completeCount).toBe(1);
  });
});

describe('SeriesPosterManager removal', () => {
  beforeEach(() => setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN));
  afterEach(() => setAccessTokenProvider(null));

  it('requires confirmation, then PATCHes an explicit null', async () => {
    let patchBody: unknown;
    server.use(
      http.patch('*/admin/series/series-alpha', async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json(
          { ...SERIES_WITH_COVER, coverImageKey: null },
          { status: 200 },
        );
      }),
    );
    const { onCoverChanged } = renderManager(
      SERIES_WITH_COVER,
      new AdapterSpy(),
    );

    fireEvent.click(screen.getByRole('button', { name: /^remove poster$/i }));
    // Nothing is sent until the second, explicit confirmation.
    expect(patchBody).toBeUndefined();

    fireEvent.click(
      screen.getByRole('button', { name: /confirm remove poster/i }),
    );

    await waitFor(() => expect(onCoverChanged).toHaveBeenCalledTimes(1));
    expect(patchBody).toEqual({ coverImageKey: null });
    expect(onCoverChanged.mock.calls[0]?.[0]).toMatchObject({ coverUrl: null });
  });

  it('keeps the current poster when removal fails', async () => {
    server.use(
      http.patch('*/admin/series/series-alpha', () =>
        HttpResponse.json(
          { statusCode: 500, code: 'INTERNAL_ERROR', message: 'boom' },
          { status: 500 },
        ),
      ),
    );
    const { onCoverChanged, container } = renderManager(
      SERIES_WITH_COVER,
      new AdapterSpy(),
    );

    fireEvent.click(screen.getByRole('button', { name: /^remove poster$/i }));
    fireEvent.click(
      screen.getByRole('button', { name: /confirm remove poster/i }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /current poster is unchanged/i,
    );
    expect(onCoverChanged).not.toHaveBeenCalled();
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      SAVED_COVER_URL,
    );
  });

  it('offers no Remove control when there is no saved poster', () => {
    renderManager(SERIES_NO_COVER, new AdapterSpy());

    expect(
      screen.queryByRole('button', { name: /remove poster/i }),
    ).not.toBeInTheDocument();
  });
});

describe('SeriesPosterManager accessibility', () => {
  beforeEach(() => setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN));
  afterEach(() => setAccessTokenProvider(null));

  it('labels the file input and describes the accepted formats and limit', () => {
    renderManager(SERIES_NO_COVER, new AdapterSpy());

    const input = screen.getByLabelText(/choose an image/i);
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
    expect(input).toHaveAccessibleDescription(/JPG, PNG, or WebP\. 10 MB/i);
  });

  it('gives the picker and the commit button distinct accessible names', () => {
    renderManager(SERIES_NO_COVER, new AdapterSpy());
    selectFile(imageFile());

    // Sharing one name would leave a screen-reader user unable to tell
    // "pick a file" from "commit the upload".
    const pickerName = screen
      .getByLabelText(/choose an image/i)
      .getAttribute('id');
    expect(pickerName).toBe('series-poster-file');
    expect(
      screen.getByRole('button', { name: /^upload poster$/i }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/^upload poster$/i)).not.toBeInTheDocument();
  });

  it('moves focus onto the confirmation, and back again, through the remove flow', async () => {
    // Both directions unmount the button that had focus. Without explicit
    // management focus lands on <body>, and a keyboard user has to tab in
    // from the top of a long form to finish — or abandon — a destructive step.
    renderManager(SERIES_WITH_COVER, new AdapterSpy());

    fireEvent.click(screen.getByRole('button', { name: /^remove poster$/i }));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /confirm remove poster/i }),
      ).toHaveFocus(),
    );

    fireEvent.click(screen.getByRole('button', { name: /keep poster/i }));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /^remove poster$/i }),
      ).toHaveFocus(),
    );
  });

  it('exposes upload status as a live region, not by color alone', () => {
    renderManager(SERIES_NO_COVER, new AdapterSpy());

    const status = screen.getByTestId('poster-status');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent(/no poster saved/i);
  });
});
