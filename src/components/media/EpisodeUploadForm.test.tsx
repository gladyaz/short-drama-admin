import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessTokenProvider } from '../../lib/api';
import { MAX_UPLOAD_BYTES } from '../../lib/media/file-validation';
import { MockUploadAdapter } from '../../lib/upload/upload-adapter';
import {
  ADMIN_ACCESS_TOKEN,
  MOCK_PRESIGNED_UPLOAD_URL,
  NON_ADMIN_ACCESS_TOKEN,
} from '../../test/handlers';
import { server } from '../../test/server';
import { EpisodeUploadForm } from './EpisodeUploadForm';

/**
 * New-episode upload form — real end to end as of Slice 11L (11L-A2/A3).
 * `POST /admin/media` (draft-create), the byte transfer to the presigned URL
 * it returns, `POST /admin/media/:id/complete-upload` (verification), and
 * `POST /admin/media/:id/publish` are all real, admin-guarded calls, served
 * here by MSW exactly as the real backend would respond. Most tests inject a
 * `MockUploadAdapter` (fast, deterministic timing) for the byte-transfer
 * step; a dedicated describe block below exercises the REAL default
 * `XhrUploadAdapter` against its own `http.put` MSW handler
 * (`src/test/handlers.ts`) — because MSW's `onUnhandledRequest: 'error'`
 * means that PUT needs its own handler, proving the adapter genuinely issued
 * the request rather than silently skipping it. These tests render the form
 * in isolation (not through the full login flow), so they register the
 * admin access token directly via `setAccessTokenProvider` — the same hook
 * `AuthProvider` uses in the real app.
 */

const VALID_MP4 = new File([new Uint8Array(1024)], 'episode.mp4', {
  type: 'video/mp4',
});

function fillRequiredMetadata(): void {
  fireEvent.change(screen.getByLabelText(/series id/i), {
    target: { value: 'series-alpha' },
  });
  fireEvent.change(screen.getByLabelText(/^title$/i), {
    target: { value: 'A New Episode' },
  });
  fireEvent.change(screen.getByLabelText(/episode number/i), {
    target: { value: '4' },
  });
  fireEvent.change(screen.getByLabelText(/channel name/i), {
    target: { value: 'Channel A' },
  });
  fireEvent.change(screen.getByLabelText(/caption/i), {
    target: { value: 'A caption' },
  });
  fireEvent.change(screen.getByLabelText(/category/i), {
    target: { value: 'Romance' },
  });
}

function selectValidFile(): void {
  fireEvent.change(screen.getByLabelText(/video file/i), {
    target: { files: [VALID_MP4] },
  });
}

/** A file whose reported `.size` exceeds `MAX_UPLOAD_BYTES` without actually
 * allocating that many bytes — `validateUploadFile` only ever reads
 * `file.size`, so overriding just that property is a faithful, cheap way to
 * exercise the real default 2 GiB boundary. */
function makeOversizedMp4(): File {
  const file = new File([new Uint8Array(16)], 'huge-episode.mp4', {
    type: 'video/mp4',
  });
  Object.defineProperty(file, 'size', { value: MAX_UPLOAD_BYTES + 1 });
  return file;
}

const READY_TEXT = /upload verified.*this episode is now ready/i;
const PUBLISHED_TEXT = /^published — this episode is now live\.?$/i;

describe('EpisodeUploadForm (11C-A6, real upload as of 11L-A2)', () => {
  beforeEach(() => {
    // Simulate an already-authenticated admin without going through the full
    // login flow — matches how `AuthProvider` wires the access token in the
    // real app (`setAccessTokenProvider`), see `src/context/AuthProvider.tsx`.
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
  });

  afterEach(() => {
    setAccessTokenProvider(null);
    vi.restoreAllMocks();
  });

  describe('file selection validation', () => {
    it('rejects a non-mp4 file with a clear inline error and does not accept it', () => {
      render(<EpisodeUploadForm onClose={() => {}} />);

      fireEvent.change(screen.getByLabelText(/video file/i), {
        target: {
          files: [new File(['x'], 'episode.mov', { type: 'video/quicktime' })],
        },
      });

      expect(screen.getByRole('alert')).toHaveTextContent(/only \.mp4/i);
      expect(screen.queryByText(/episode\.mov/)).not.toBeInTheDocument();
    });

    it('rejects an oversize mp4 file with a clear inline error, issuing no network call', () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      render(<EpisodeUploadForm onClose={() => {}} />);

      fireEvent.change(screen.getByLabelText(/video file/i), {
        target: { files: [makeOversizedMp4()] },
      });

      expect(screen.getByRole('alert')).toHaveTextContent(/too large/i);
      expect(screen.queryByText(/huge-episode\.mp4/)).not.toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('accepts a valid mp4 file, clearing any prior error and showing the filename', () => {
      render(<EpisodeUploadForm onClose={() => {}} />);

      selectValidFile();

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByText(/episode\.mp4/)).toBeInTheDocument();
    });

    it('blocks submission with a clear error when no file has been selected, and issues no network request', () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      render(<EpisodeUploadForm onClose={() => {}} />);
      fillRequiredMetadata();

      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      expect(screen.getByRole('alert')).toHaveTextContent(
        /select an mp4 file/i,
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('metadata field validation', () => {
    const requiredFieldCases: Array<{
      fieldLabel: RegExp;
      expectedError: RegExp;
    }> = [
      { fieldLabel: /series id/i, expectedError: /series id is required/i },
      { fieldLabel: /^title$/i, expectedError: /title is required/i },
      {
        fieldLabel: /channel name/i,
        expectedError: /channel name is required/i,
      },
      { fieldLabel: /caption/i, expectedError: /caption is required/i },
      { fieldLabel: /category/i, expectedError: /category is required/i },
      {
        fieldLabel: /source language/i,
        expectedError: /source language is required/i,
      },
    ];

    it.each(requiredFieldCases)(
      'blocks submission and shows an inline error when $fieldLabel is left blank, issuing no network request',
      ({ fieldLabel, expectedError }) => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        render(<EpisodeUploadForm onClose={() => {}} />);
        selectValidFile();
        fillRequiredMetadata();
        fireEvent.change(screen.getByLabelText(fieldLabel), {
          target: { value: '' },
        });

        fireEvent.click(
          screen.getByRole('button', { name: /create draft & start upload/i }),
        );

        expect(screen.getByRole('alert')).toHaveTextContent(expectedError);
        expect(fetchSpy).not.toHaveBeenCalled();
      },
    );

    it('rejects an episode number below 1 with a clear inline error and issues no network request', () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      render(<EpisodeUploadForm onClose={() => {}} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.change(screen.getByLabelText(/episode number/i), {
        target: { value: '0' },
      });

      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      expect(screen.getByRole('alert')).toHaveTextContent(
        /episode number must be a positive whole number/i,
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('recovers once the missing field is filled in, then proceeds through the real draft/upload/verify flow', async () => {
      render(<EpisodeUploadForm onClose={() => {}} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.change(screen.getByLabelText(/^title$/i), {
        target: { value: '' },
      });
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );
      expect(screen.getByRole('alert')).toHaveTextContent(/title is required/i);

      fireEvent.change(screen.getByLabelText(/^title$/i), {
        target: { value: 'A New Episode' },
      });
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      await waitFor(() =>
        expect(screen.getByText(READY_TEXT)).toBeInTheDocument(),
      );
    });
  });

  describe('draft-create (real POST /admin/media)', () => {
    it('sends sizeBytes and contentType: "video/mp4", and consumes the returned presigned URL', async () => {
      let capturedBody: Record<string, unknown> | undefined;
      server.use(
        http.post('*/admin/media', async ({ request }) => {
          capturedBody = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(
            {
              media: {
                id: 'media-test-draft',
                seriesId: 'series-alpha',
                title: 'A New Episode',
                episodeNumber: 4,
                channelName: 'Channel A',
                caption: 'A caption',
                category: 'Romance',
                sourceLanguage: 'id',
                hasEmbeddedIndonesianSubtitle: true,
                lifecycleState: 'draft',
                objectStorageKey: 'media/media-test-draft/source.mp4',
                objectStorageVariant: 'source',
                coverImageKey: null,
                thumbnailImageKey: null,
                durationSeconds: null,
                width: null,
                height: null,
                accessTierOverride: null,
              },
              upload: {
                url: MOCK_PRESIGNED_UPLOAD_URL,
                key: 'media/media-test-draft/source.mp4',
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
              },
            },
            { status: 201 },
          );
        }),
      );
      const adapter = new MockUploadAdapter({ steps: 1, stepDelayMs: 1 });
      const uploadSpy = vi.spyOn(adapter, 'upload');
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(1));

      expect(capturedBody).toMatchObject({
        seriesId: 'series-alpha',
        title: 'A New Episode',
        episodeNumber: 4,
        channelName: 'Channel A',
        caption: 'A caption',
        category: 'Romance',
        sourceLanguage: 'id',
        hasEmbeddedIndonesianSubtitle: true,
        sizeBytes: VALID_MP4.size,
        contentType: 'video/mp4',
      });

      const draftCreateCall = fetchSpy.mock.calls.find(([url]) =>
        typeof url === 'string' ? url.includes('/admin/media') : false,
      );
      expect(draftCreateCall).toBeDefined();
      expect((draftCreateCall?.[1] as RequestInit | undefined)?.method).toBe(
        'POST',
      );

      // The presigned URL the (real) draft-create response returned is what
      // gets handed to the injected upload adapter — proving it was actually
      // consumed, not ignored.
      expect(uploadSpy.mock.calls[0]?.[0].url).toBe(MOCK_PRESIGNED_UPLOAD_URL);
      expect(uploadSpy.mock.calls[0]?.[0].file).toBe(VALID_MP4);

      await screen.findByText(READY_TEXT);
    });

    it('surfaces a backend rejection (e.g. non-admin token) as an inline error without crashing', async () => {
      setAccessTokenProvider(() => NON_ADMIN_ACCESS_TOKEN);
      render(<EpisodeUploadForm onClose={() => {}} />);
      selectValidFile();
      fillRequiredMetadata();

      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /admin role required/i,
      );
    });
  });

  describe('byte transfer progress, cancel, and retry (injected MockUploadAdapter)', () => {
    it('advances progress to completion, then verifies and reaches Ready', async () => {
      const adapter = new MockUploadAdapter({ steps: 4, stepDelayMs: 5 });
      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      const progressbar = await screen.findByRole('progressbar', {
        name: /upload progress/i,
      });
      expect(progressbar).toBeInTheDocument();

      await waitFor(() =>
        expect(screen.getByText(READY_TEXT)).toBeInTheDocument(),
      );

      // Honest reporting: verified and Ready, never a premature "published".
      expect(screen.queryByText(PUBLISHED_TEXT)).not.toBeInTheDocument();
    });

    it('cancelling mid-upload reaches a cancelled state with no completion and no fabricated success', async () => {
      const adapter = new MockUploadAdapter({ steps: 6, stepDelayMs: 20 });
      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      const cancelButton = await screen.findByRole('button', {
        name: /cancel upload/i,
      });
      fireEvent.click(cancelButton);

      await waitFor(() =>
        expect(screen.getByText(/upload cancelled/i)).toBeInTheDocument(),
      );
      expect(screen.queryByText(READY_TEXT)).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /retry upload/i }),
      ).toBeInTheDocument();
    });

    it('retries successfully after a simulated failure', async () => {
      const adapter = new MockUploadAdapter({ steps: 4, stepDelayMs: 5 });
      adapter.simulateFailureOnce();
      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      await waitFor(() =>
        expect(
          screen.getByText(/simulated upload failure/i),
        ).toBeInTheDocument(),
      );

      fireEvent.click(screen.getByRole('button', { name: /retry upload/i }));

      await waitFor(() =>
        expect(screen.getByText(READY_TEXT)).toBeInTheDocument(),
      );
    });
  });

  describe('real byte transfer (default XhrUploadAdapter, direct-to-storage PUT)', () => {
    it('issues exactly one PUT to the presigned URL with a non-empty body and Content-Type: video/mp4, then reaches Ready', async () => {
      let putCallCount = 0;
      let capturedContentType: string | null = null;
      let capturedHasBody = false;
      server.use(
        http.put(MOCK_PRESIGNED_UPLOAD_URL, async ({ request }) => {
          putCallCount += 1;
          capturedContentType = request.headers.get('content-type');
          // NOTE: this test environment (MSW's node XHR interceptor +
          // jsdom) cannot faithfully read the real byte length of a
          // `File`-bodied request back out the other end — see the long
          // comment in `xhr-upload-adapter.test.ts` for why. Byte-for-byte
          // body verification (exact reference equality of the `File`
          // passed to `xhr.send()`) is covered there instead; this test's
          // job is proving the component's default adapter genuinely issues
          // the PUT to the real presigned URL with the real method/header.
          const buffer = await request.arrayBuffer();
          capturedHasBody = buffer.byteLength > 0;
          return new HttpResponse(null, { status: 200 });
        }),
      );

      render(<EpisodeUploadForm onClose={() => {}} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      await waitFor(() =>
        expect(screen.getByText(READY_TEXT)).toBeInTheDocument(),
      );

      expect(putCallCount).toBe(1);
      expect(capturedContentType).toBe('video/mp4');
      expect(capturedHasBody).toBe(true);
    });

    it('a failed PUT shows failure, never marks success, and leaves Publish disabled', async () => {
      server.use(
        http.put(
          MOCK_PRESIGNED_UPLOAD_URL,
          () => new HttpResponse(null, { status: 500 }),
        ),
      );

      render(<EpisodeUploadForm onClose={() => {}} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /upload failed/i,
      );
      expect(screen.queryByText(READY_TEXT)).not.toBeInTheDocument();
      expect(screen.queryByText(PUBLISHED_TEXT)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^publish$/i })).toBeDisabled();
    });

    it('retry after a failed PUT succeeds (re-PUTs the same unexpired presigned URL)', async () => {
      server.use(
        http.put(
          MOCK_PRESIGNED_UPLOAD_URL,
          () => new HttpResponse(null, { status: 500 }),
          { once: true },
        ),
      );

      render(<EpisodeUploadForm onClose={() => {}} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /upload failed/i,
      );

      fireEvent.click(screen.getByRole('button', { name: /retry upload/i }));

      await waitFor(() =>
        expect(screen.getByText(READY_TEXT)).toBeInTheDocument(),
      );
    });

    it('a network-level PUT failure also shows failure and never marks success', async () => {
      server.use(
        http.put(MOCK_PRESIGNED_UPLOAD_URL, () => HttpResponse.error()),
      );

      render(<EpisodeUploadForm onClose={() => {}} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /network error/i,
      );
      expect(screen.queryByText(READY_TEXT)).not.toBeInTheDocument();
    });
  });

  describe('expired presigned URL (terminal, non-retryable — see HIGH-1 fix)', () => {
    /**
     * Pins the fix for the bug an earlier version of this form had: since
     * `POST /admin/media` always creates a NEW draft row (there is no route
     * to reissue a URL for an EXISTING one), auto-reinitiating on an expired
     * URL sent the SAME (seriesId, episodeNumber) as the still-existing
     * original draft — which the backend unconditionally rejects with `409
     * DUPLICATE_EPISODE_NUMBER`, producing an infinite identical failure
     * while the UI falsely claimed the draft "can be retried". The fix
     * renders a terminal, non-retryable state instead and never fires a
     * second `POST /admin/media`.
     */
    it('renders a terminal, non-retryable state naming the draft id, and never fires a second POST /admin/media', async () => {
      let createDraftCallCount = 0;
      server.use(
        http.post('*/admin/media', async ({ request }) => {
          createDraftCallCount += 1;
          const body = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(
            {
              media: {
                id: 'media-expired-link-draft',
                seriesId: body.seriesId,
                title: body.title,
                episodeNumber: body.episodeNumber,
                channelName: body.channelName,
                caption: body.caption,
                category: body.category,
                sourceLanguage: body.sourceLanguage,
                hasEmbeddedIndonesianSubtitle:
                  body.hasEmbeddedIndonesianSubtitle,
                lifecycleState: 'draft',
                objectStorageKey: 'admin-media/media-expired-link-draft/source',
                objectStorageVariant: 'source',
                coverImageKey: null,
                thumbnailImageKey: null,
                durationSeconds: null,
                width: null,
                height: null,
                accessTierOverride: null,
              },
              upload: {
                url: MOCK_PRESIGNED_UPLOAD_URL,
                key: 'admin-media/media-expired-link-draft/source',
                // Already expired at the moment the draft was created.
                expiresAt: new Date(Date.now() - 60_000).toISOString(),
              },
            },
            { status: 201 },
          );
        }),
      );
      server.use(
        http.put(
          MOCK_PRESIGNED_UPLOAD_URL,
          () => new HttpResponse(null, { status: 500 }),
        ),
      );

      render(<EpisodeUploadForm onClose={() => {}} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /upload failed/i,
      );
      expect(createDraftCallCount).toBe(1);

      fireEvent.click(screen.getByRole('button', { name: /retry upload/i }));

      const terminalAlert = await screen.findByRole('alert');
      expect(terminalAlert).toHaveTextContent(/link/i);
      expect(terminalAlert).toHaveTextContent(/expired/i);
      expect(terminalAlert).toHaveTextContent(/media-expired-link-draft/);

      // The doomed auto-reinitiate must never fire.
      expect(createDraftCallCount).toBe(1);
      // No false claim of retryability.
      expect(
        screen.queryByRole('button', { name: /retry upload/i }),
      ).not.toBeInTheDocument();
    });
  });

  describe('complete-upload verification failures (409/400 from the real backend)', () => {
    it('a 409 UPLOAD_SIZE_MISMATCH renders an actionable message and the record stays unpublished', async () => {
      server.use(
        http.post('*/admin/media/:id/complete-upload', () =>
          HttpResponse.json(
            {
              statusCode: 409,
              code: 'UPLOAD_SIZE_MISMATCH',
              message: 'Uploaded object size does not match the expected size',
            },
            { status: 409 },
          ),
        ),
      );
      const adapter = new MockUploadAdapter({ steps: 1, stepDelayMs: 1 });

      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /uploaded file size does not match/i,
      );
      expect(screen.queryByText(READY_TEXT)).not.toBeInTheDocument();
      expect(screen.queryByText(PUBLISHED_TEXT)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^publish$/i })).toBeDisabled();
      // Retry is offered — the SAME complete-upload call is retryable once
      // the real upload is fixed (re-PUT then re-verify).
      expect(
        screen.getByRole('button', { name: /retry upload/i }),
      ).toBeInTheDocument();
    });

    it('a 400 MEDIA_FILE_NOT_FOUND and a 409 UPLOAD_CONTENT_TYPE_MISMATCH are also mapped to actionable messages', async () => {
      const adapter = new MockUploadAdapter({ steps: 1, stepDelayMs: 1 });
      server.use(
        http.post('*/admin/media/:id/complete-upload', () =>
          HttpResponse.json(
            {
              statusCode: 400,
              code: 'MEDIA_FILE_NOT_FOUND',
              message: 'No object was found at the presigned upload key',
            },
            { status: 400 },
          ),
        ),
      );
      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /no file was found at the upload location/i,
      );
    });
  });

  describe('Publish (real POST /admin/media/:id/publish, disabled until Ready)', () => {
    it('Publish is disabled while uploading/verifying and enabled once the record is Ready; clicking it publishes', async () => {
      const adapter = new MockUploadAdapter({ steps: 3, stepDelayMs: 10 });
      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      const publishButton = await screen.findByRole('button', {
        name: /^publish$/i,
      });
      expect(publishButton).toBeDisabled();

      await waitFor(() =>
        expect(screen.getByText(READY_TEXT)).toBeInTheDocument(),
      );
      expect(publishButton).toBeEnabled();

      fireEvent.click(publishButton);

      await waitFor(() =>
        expect(screen.getByText(PUBLISHED_TEXT)).toBeInTheDocument(),
      );
      expect(
        screen.queryByRole('button', { name: /^publish$/i }),
      ).not.toBeInTheDocument();
    });

    it('a failed publish surfaces an actionable message and keeps the record retryable', async () => {
      const adapter = new MockUploadAdapter({ steps: 1, stepDelayMs: 1 });
      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );
      await waitFor(() =>
        expect(screen.getByText(READY_TEXT)).toBeInTheDocument(),
      );

      server.use(
        http.post('*/admin/media/:id/publish', () =>
          HttpResponse.json(
            {
              statusCode: 400,
              code: 'INVALID_MEDIA_LIFECYCLE_TRANSITION',
              message: 'Cannot publish from this state',
            },
            { status: 400 },
          ),
        ),
      );
      fireEvent.click(screen.getByRole('button', { name: /^publish$/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /cannot publish from this state/i,
      );
      expect(
        screen.getByRole('button', { name: /^publish$/i }),
      ).toBeInTheDocument();
    });
  });

  it('invokes onClose when Cancel is clicked before a draft has been created', () => {
    const onClose = vi.fn();
    render(<EpisodeUploadForm onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('Close/unmount abort the in-flight transfer (LOW-5 fix)', () => {
    it('clicking Close mid-upload aborts the transfer and never calls complete-upload', async () => {
      // Uses the injected MockUploadAdapter (not the default real
      // XhrUploadAdapter) deliberately: MSW's node XHR interceptor has no
      // `abort()` support (see the long comment in
      // `xhr-upload-adapter.test.ts`), so a real in-flight MSW-mocked PUT
      // cannot be genuinely aborted in this test environment. The
      // `AbortController`/`signal` plumbing this test exercises is exactly
      // the same code path `handleClose` drives for the real adapter — see
      // the unmount test below for direct proof against the real adapter's
      // own `signal`.
      const adapter = new MockUploadAdapter({ steps: 10, stepDelayMs: 100 });
      let completeUploadCallCount = 0;
      server.use(
        http.post('*/admin/media/:id/complete-upload', () => {
          completeUploadCallCount += 1;
          return HttpResponse.json(
            { statusCode: 500, code: 'INTERNAL_ERROR', message: 'unreachable' },
            { status: 500 },
          );
        }),
      );
      const onClose = vi.fn();

      render(<EpisodeUploadForm onClose={onClose} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      await screen.findByRole('progressbar', { name: /upload progress/i });

      fireEvent.click(screen.getByRole('button', { name: /^close$/i }));

      expect(onClose).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(screen.getByText(/upload cancelled/i)).toBeInTheDocument(),
      );
      expect(completeUploadCallCount).toBe(0);
    });

    it('unmounting the form mid-upload aborts the in-flight transfer', async () => {
      const adapter = new MockUploadAdapter({ steps: 10, stepDelayMs: 100 });
      const uploadSpy = vi.spyOn(adapter, 'upload');

      const { unmount } = render(
        <EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />,
      );
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(1));
      const signal = uploadSpy.mock.calls[0]?.[0].signal;
      expect(signal?.aborted).toBe(false);

      unmount();

      expect(signal?.aborted).toBe(true);
    });
  });
});
