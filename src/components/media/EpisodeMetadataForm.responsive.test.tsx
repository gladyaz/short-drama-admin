import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AdminMediaDto } from '../../lib/api';
import { renderAtWidth } from '../../test/renderAtWidth';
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
};

const PHONE_WIDTH = 375;
const DESKTOP_WIDTH = 1024;

/**
 * Responsive hardening (11C-R3): one-column layout, `Button`-primitive
 * Save/Cancel, and a phone-only sticky action bar. Kept in a separate file
 * from `EpisodeMetadataForm.test.tsx` so the original real-PATCH/validation
 * suite (5 tests) stays byte-for-byte unedited.
 */
describe('EpisodeMetadataForm responsive hardening (11C-R3)', () => {
  it('title/episode-number row is a single column below sm (no side-by-side fields)', () => {
    render(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    const title = screen.getByLabelText(/^title$/i);
    const episodeNumber = screen.getByLabelText(/episode number/i);
    const row = title.closest('div.grid') as HTMLElement;
    expect(row).toContainElement(episodeNumber);
    // The two-column layout only applies from `sm:` up — there is no bare
    // (un-prefixed) `grid-cols-*` class, so the row is Tailwind's default
    // single implicit column below `sm`.
    expect(row.className).toContain('sm:grid-cols-2');
    expect(row.className.split(/\s+/)).not.toContain('grid-cols-2');
  });

  it('Save changes / Cancel use the shared Button primitive (>= 44px touch target)', () => {
    render(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    expect(
      screen.getByRole('button', { name: /save changes/i }).className,
    ).toContain('min-h-11');
    expect(
      screen.getByRole('button', { name: /cancel/i }).className,
    ).toContain('min-h-11');
  });

  it('text inputs/textarea use a >= 44px comfortable touch height', () => {
    render(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    expect(screen.getByLabelText(/^title$/i).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/^caption$/i).className).toContain(
      'min-h-11',
    );
  });

  it('the Save/Cancel action row is inline (not sticky) at the DEFAULT viewport', () => {
    render(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    const bar = screen.getByRole('button', { name: /save changes/i })
      .parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
  });

  it('the Save/Cancel action row is inline (not sticky) at sm/md+ (desktop) width', () => {
    renderAtWidth(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={() => {}}
      />,
      DESKTOP_WIDTH,
    );

    const bar = screen.getByRole('button', { name: /save changes/i })
      .parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
  });

  it('the Save/Cancel action row becomes a safe-area-padded sticky bottom bar below md (phone width)', () => {
    renderAtWidth(
      <EpisodeMetadataForm
        episode={EPISODE}
        onClose={() => {}}
        onSaved={() => {}}
      />,
      PHONE_WIDTH,
    );

    const bar = screen.getByRole('button', { name: /save changes/i })
      .parentElement as HTMLElement;
    expect(bar.className).toContain('sticky');
    expect(bar.className).toContain('bottom-0');
    expect(bar.className).toContain('pb-safe');
  });
});
