import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessTokenProvider } from '../../lib/api';
import { MockUploadAdapter } from '../../lib/upload/upload-adapter';
import { ADMIN_ACCESS_TOKEN } from '../../test/handlers';
import { renderAtWidth } from '../../test/renderAtWidth';
import { EpisodeUploadForm } from './EpisodeUploadForm';

const PHONE_WIDTH = 375;
const DESKTOP_WIDTH = 1024;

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

/**
 * Responsive hardening (11C-R3): the initial "Create draft & start
 * upload"/"Cancel" row becomes a phone-only sticky, safe-area-padded action
 * bar. Kept separate from `EpisodeUploadForm.test.tsx` (18 tests covering the
 * real draft-create + mock upload adapter flow) so that suite stays
 * byte-for-byte unedited.
 */
describe('EpisodeUploadForm responsive hardening (11C-R3)', () => {
  it('the Create draft/Cancel row is inline (not sticky) at the DEFAULT viewport', () => {
    render(<EpisodeUploadForm onClose={() => {}} />);

    const bar = screen.getByRole('button', {
      name: /create draft & start upload/i,
    }).parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
  });

  it('the Create draft/Cancel row is inline (not sticky) at sm/md+ (desktop) width', () => {
    renderAtWidth(<EpisodeUploadForm onClose={() => {}} />, DESKTOP_WIDTH);

    const bar = screen.getByRole('button', {
      name: /create draft & start upload/i,
    }).parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
  });

  it('the Create draft/Cancel row becomes a safe-area-padded sticky bottom bar below md (phone width)', () => {
    renderAtWidth(<EpisodeUploadForm onClose={() => {}} />, PHONE_WIDTH);

    const bar = screen.getByRole('button', {
      name: /create draft & start upload/i,
    }).parentElement as HTMLElement;
    expect(bar.className).toContain('sticky');
    expect(bar.className).toContain('bottom-0');
    expect(bar.className).toContain('pb-safe');
  });
});

/**
 * Touch-target hardening (11C-R3, fix cycle 1): every metadata control and
 * every action button in this form must carry a >=44px hit area. The
 * metadata inputs/textarea get the `min-h-11` floor class directly; the
 * action buttons are migrated onto the shared `Button` primitive, which
 * bakes `min-h-11` into every variant/size. Asserting `min-h-11` on each
 * control (rather than just presence/label) means these assertions fail if
 * the class or the `Button` migration were reverted.
 */
describe('EpisodeUploadForm touch targets (11C-R3 fix cycle 1)', () => {
  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
  });

  afterEach(() => {
    setAccessTokenProvider(null);
    vi.restoreAllMocks();
  });

  it('every metadata field carries the min-h-11 touch-target floor', () => {
    render(<EpisodeUploadForm onClose={() => {}} />);

    expect(screen.getByLabelText(/series id/i).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/episode number/i).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/^title$/i).className).toContain('min-h-11');
    expect(screen.getByLabelText(/channel name/i).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/^category$/i).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/^caption$/i).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/source language/i).className).toContain(
      'min-h-11',
    );
  });

  it('the "Create draft & start upload" and "Cancel" buttons render as the Button primitive (min-h-11)', () => {
    render(<EpisodeUploadForm onClose={() => {}} />);

    expect(
      screen.getByRole('button', { name: /create draft & start upload/i })
        .className,
    ).toContain('min-h-11');
    expect(
      screen.getByRole('button', { name: /^cancel$/i }).className,
    ).toContain('min-h-11');
  });

  it('the "Cancel upload" and "Retry upload" buttons render as the Button primitive (min-h-11)', async () => {
    const adapter = new MockUploadAdapter({ steps: 6, stepDelayMs: 20 });
    render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
    selectValidFile();
    fillRequiredMetadata();
    fireEvent.click(
      screen.getByRole('button', { name: /create draft & start upload/i }),
    );

    const cancelUploadButton = await screen.findByRole('button', {
      name: /cancel upload/i,
    });
    expect(cancelUploadButton.className).toContain('min-h-11');
    fireEvent.click(cancelUploadButton);

    const retryButton = await screen.findByRole('button', {
      name: /retry upload/i,
    });
    expect(retryButton.className).toContain('min-h-11');
  });

  it('the "Close" button renders as the Button primitive (min-h-11) once a draft exists', async () => {
    const adapter = new MockUploadAdapter({ steps: 1, stepDelayMs: 1 });
    render(<EpisodeUploadForm onClose={() => {}} uploadAdapter={adapter} />);
    selectValidFile();
    fillRequiredMetadata();
    fireEvent.click(
      screen.getByRole('button', { name: /create draft & start upload/i }),
    );

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /^close$/i }).className,
      ).toContain('min-h-11'),
    );
  });
});
