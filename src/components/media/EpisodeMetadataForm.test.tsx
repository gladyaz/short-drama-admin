import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessTokenProvider, type AdminMediaDto } from '../../lib/api';
import { ADMIN_ACCESS_TOKEN } from '../../test/handlers';
import { server } from '../../test/server';
import { EpisodeMetadataForm } from './EpisodeMetadataForm';

const EPISODE: AdminMediaDto = {
  id: 'video-alpha-1',
  seriesId: 'series-alpha',
  title: 'Alpha Beginnings',
  episodeNumber: 1,
  channelName: 'Channel A',
  caption: 'Original caption',
  category: 'Romance',
  sourceLanguage: 'id',
  hasEmbeddedIndonesianSubtitle: true,
  lifecycleState: 'published',
  objectStorageKey: null,
  objectStorageVariant: null,
  coverImageKey: null,
  thumbnailImageKey: null,
  durationSeconds: null,
  width: null,
  height: null,
  accessTierOverride: 'free',
  accessTier: 'free',
};

/**
 * The episode metadata edit form is REAL as of Slice #4 (work unit 11F-6):
 * `PATCH /admin/media/:id`. These tests render the form in isolation against
 * MSW, registering the admin access token directly (mirroring
 * `EpisodeUploadForm.test.tsx`).
 */
describe('EpisodeMetadataForm (real, 11F-6)', () => {
  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
  });

  afterEach(() => {
    setAccessTokenProvider(null);
    vi.restoreAllMocks();
  });

  it('pre-fills every field from the given episode', () => {
    render(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    expect(screen.getByLabelText(/^title$/i)).toHaveValue('Alpha Beginnings');
    expect(screen.getByLabelText(/category/i)).toHaveValue('Romance');
    expect(screen.getByLabelText(/channel name/i)).toHaveValue('Channel A');
    expect(screen.getByLabelText(/episode number/i)).toHaveValue(1);
  });

  it('saves via the real PATCH /admin/media/:id and reports the updated row via onSaved', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    server.use(
      http.patch('*/admin/media/video-alpha-1', async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          { ...EPISODE, title: 'A New Title' },
          { status: 200 },
        );
      }),
    );
    const onSaved = vi.fn();

    render(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={onSaved}
      />,
    );

    fireEvent.change(screen.getByLabelText(/^title$/i), {
      target: { value: 'A New Title' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(capturedBody).toMatchObject({ title: 'A New Title' });
    expect(onSaved.mock.calls[0]?.[0]).toMatchObject({ title: 'A New Title' });
  });

  it('blocks submission with a client-side error when title is cleared, issuing no network request', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    fireEvent.change(screen.getByLabelText(/^title$/i), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/title is required/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('surfaces a 409 duplicate-episode-number conflict from the real backend as a clear inline message', async () => {
    server.use(
      http.patch('*/admin/media/video-alpha-1', () =>
        HttpResponse.json(
          {
            statusCode: 409,
            code: 'DUPLICATE_EPISODE_NUMBER',
            message: 'Episode number already used in this series',
          },
          { status: 409 },
        ),
      ),
    );
    const onSaved = vi.fn();

    render(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={onSaved}
      />,
    );

    fireEvent.change(screen.getByLabelText(/episode number/i), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/already used/i);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('invokes onClose when Cancel is clicked', () => {
    const onClose = vi.fn();
    render(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={onClose}
        onSaved={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
