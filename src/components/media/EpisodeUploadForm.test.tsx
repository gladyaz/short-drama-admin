import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessTokenProvider } from '../../lib/api';
import { MockUploadAdapter } from '../../lib/upload/upload-adapter';
import {
  ADMIN_ACCESS_TOKEN,
  MOCK_PRESIGNED_UPLOAD_URL,
  NON_ADMIN_ACCESS_TOKEN,
} from '../../test/handlers';
import { server } from '../../test/server';
import { EpisodeUploadForm } from './EpisodeUploadForm';

/**
 * New-episode upload form (11C-A6). Draft-create (`POST /admin/media`) is
 * REAL — served here by MSW exactly as the real, admin-guarded backend
 * endpoint would respond. The byte transfer is always the `MockUploadAdapter`
 * (`src/lib/upload/upload-adapter.ts`), injected with fast, deterministic
 * timing so progress/cancel/retry can be asserted without flakiness. These
 * tests render the form in isolation (not through the full login flow), so
 * they register the admin access token directly via `setAccessTokenProvider`
 * — the same hook `AuthProvider` uses in the real app.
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

describe('EpisodeUploadForm (11C-A6)', () => {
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

    it('recovers once the missing field is filled in, then proceeds to draft-create', async () => {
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
        expect(
          screen.getByText(
            /draft created and the simulated byte transfer finished/i,
          ),
        ).toBeInTheDocument(),
      );
    });
  });

  describe('draft-create (real POST /admin/media)', () => {
    it('calls the real POST /admin/media with the submitted metadata and consumes the returned presigned URL', async () => {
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
      });

      const draftCreateCall = fetchSpy.mock.calls.find(([url]) =>
        typeof url === 'string' ? url.includes('/admin/media') : false,
      );
      expect(draftCreateCall).toBeDefined();
      expect((draftCreateCall?.[1] as RequestInit | undefined)?.method).toBe(
        'POST',
      );

      // The presigned URL the (real) draft-create response returned is what
      // gets handed to the (mock) upload adapter — proving it was actually
      // consumed, not ignored.
      expect(uploadSpy.mock.calls[0]?.[0].url).toBe(MOCK_PRESIGNED_UPLOAD_URL);
      expect(uploadSpy.mock.calls[0]?.[0].file).toBe(VALID_MP4);

      await screen.findByText(
        /draft created and the simulated byte transfer finished/i,
      );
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

  describe('mock upload progress, cancel, and retry', () => {
    it('advances progress to completion via the mock adapter and never claims a real success', async () => {
      const adapter = new MockUploadAdapter({ steps: 4, stepDelayMs: 5 });
      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      const progressbar = await screen.findByRole('progressbar');
      expect(progressbar).toBeInTheDocument();

      await waitFor(() =>
        expect(
          screen.getByText(
            /draft created and the simulated byte transfer finished/i,
          ),
        ).toBeInTheDocument(),
      );

      // Honest reporting: real draft, simulated transfer, still draft state
      // — never an unqualified "ready"/"published"/"live" claim.
      expect(
        screen.getByText(/lifecycle state remains "draft"/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/\bready\b/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/\bpublished\b/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/\blive\b/i)).not.toBeInTheDocument();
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
      expect(
        screen.queryByText(
          /draft created and the simulated byte transfer finished/i,
        ),
      ).not.toBeInTheDocument();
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
          screen.getByText(/simulated upload failed/i),
        ).toBeInTheDocument(),
      );

      fireEvent.click(screen.getByRole('button', { name: /retry upload/i }));

      await waitFor(() =>
        expect(
          screen.getByText(
            /draft created and the simulated byte transfer finished/i,
          ),
        ).toBeInTheDocument(),
      );
    });
  });

  describe('no fabricated success / no real byte transfer', () => {
    it('the only backend call made across a full successful flow is POST /admin/media — no PUT, no other network call', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const adapter = new MockUploadAdapter({ steps: 2, stepDelayMs: 1 });
      render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
      selectValidFile();
      fillRequiredMetadata();
      fireEvent.click(
        screen.getByRole('button', { name: /create draft & start upload/i }),
      );

      await waitFor(() =>
        expect(
          screen.getByText(
            /draft created and the simulated byte transfer finished/i,
          ),
        ).toBeInTheDocument(),
      );

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] as [
        string,
        RequestInit | undefined,
      ];
      expect(url).toContain('/admin/media');
      expect(init?.method).toBe('POST');
      // Never a PUT to the presigned URL (that would be a real byte transfer).
      expect(
        fetchSpy.mock.calls.some(([callUrl]) =>
          typeof callUrl === 'string'
            ? callUrl.includes('mock-presigned.example.test')
            : false,
        ),
      ).toBe(false);
    });
  });

  it('invokes onClose when Cancel is clicked before a draft has been created', () => {
    const onClose = vi.fn();
    render(<EpisodeUploadForm onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
