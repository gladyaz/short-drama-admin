import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VideoResponseDto } from '../../lib/api';
import { EpisodeMetadataForm } from './EpisodeMetadataForm';

const EPISODE: VideoResponseDto = {
  id: 'video-alpha-1',
  seriesId: 'series-alpha',
  title: 'Alpha Beginnings',
  episodeNumber: 1,
  channelName: 'Channel A',
  caption: 'Original caption',
  category: 'Romance',
  storageKey: 'videos/test.mp4',
  playbackUrl: 'https://cdn.example.test/videos/test.mp4',
  sourceLanguage: 'id',
  hasEmbeddedIndonesianSubtitle: true,
  likeCount: 0,
};

/**
 * The episode metadata edit form is CONTRACT-ONLY (11C-A5): there is no
 * metadata `PATCH` endpoint. These tests assert the badge is visibly present
 * and that no interaction — including a direct, programmatic form submission
 * that bypasses the disabled submit button — can ever produce a fake success
 * or issue a real network request. Mirrors `SeriesForm.test.tsx` (11C-A4).
 */
describe('EpisodeMetadataForm (contract-only)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('pre-fills from the given episode and renders a "pending backend endpoint" badge', () => {
    render(<EpisodeMetadataForm episode={EPISODE} onClose={() => {}} />);

    expect(screen.getByLabelText(/^title$/i)).toHaveValue('Alpha Beginnings');
    expect(screen.getByLabelText(/category/i)).toHaveValue('Romance');
    expect(screen.getByLabelText(/channel name/i)).toHaveValue('Channel A');
    expect(screen.getByText(/pending backend endpoint/i)).toBeInTheDocument();
  });

  it('disables the submit button so a normal click cannot submit the form', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<EpisodeMetadataForm episode={EPISODE} onClose={() => {}} />);

    const submitButton = screen.getByRole('button', { name: /save changes/i });
    expect(submitButton).toBeDisabled();

    fireEvent.click(submitButton);

    expect(screen.queryByText(/not available yet/i)).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('never fabricates success and never issues a network request even if the form is submitted directly (bypassing the disabled button)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<EpisodeMetadataForm episode={EPISODE} onClose={() => {}} />);

    fireEvent.change(screen.getByLabelText(/^title$/i), {
      target: { value: 'A New Title' },
    });

    const submitButton = screen.getByRole('button', { name: /save changes/i });
    const form = submitButton.closest('form');
    expect(form).not.toBeNull();

    fireEvent.submit(form as HTMLFormElement);

    expect(
      await screen.findByText(/not available yet.*no backend endpoint/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/success/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^updated$/i)).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('invokes onClose when Cancel is clicked', () => {
    const onClose = vi.fn();
    render(<EpisodeMetadataForm episode={EPISODE} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
