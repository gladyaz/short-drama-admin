import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessTokenProvider } from '../../lib/api';
import { createQueryClient } from '../../lib/query-client';
import { ADMIN_ACCESS_TOKEN, ADMIN_MEDIA_READY_ID } from '../../test/handlers';
import { setViewport } from '../../test/matchMedia';
import { ManageMediaPanel } from './ManageMediaPanel';

const PHONE_WIDTH = 375;
const DESKTOP_WIDTH = 1024;

function renderPanel(): void {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ManageMediaPanel />
    </QueryClientProvider>,
  );
}

async function lookUp(id: string): Promise<void> {
  fireEvent.change(screen.getByLabelText(/media id/i), {
    target: { value: id },
  });
  fireEvent.click(screen.getByRole('button', { name: /look up/i }));
  await screen.findByRole('button', { name: /^publish$/i });
}

/**
 * Responsive hardening (11C-R3): the Publish/Unpublish "detail flow" action
 * becomes a phone-only sticky, safe-area-padded action bar. Kept separate
 * from a hypothetical `ManageMediaPanel.test.tsx` (this panel is otherwise
 * only exercised through `App.media.test.tsx`) so that suite stays
 * byte-for-byte unedited.
 */
describe('ManageMediaPanel responsive hardening (11C-R3)', () => {
  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
  });

  afterEach(() => {
    setAccessTokenProvider(null);
    vi.restoreAllMocks();
  });

  it('the Publish action is inline (not sticky) at the DEFAULT viewport', async () => {
    renderPanel();
    await lookUp(ADMIN_MEDIA_READY_ID);

    const bar = screen.getByRole('button', { name: /^publish$/i })
      .parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
  });

  it('the Publish action is inline (not sticky) at sm/md+ (desktop) width', async () => {
    setViewport(DESKTOP_WIDTH);
    renderPanel();
    await lookUp(ADMIN_MEDIA_READY_ID);

    const bar = screen.getByRole('button', { name: /^publish$/i })
      .parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
  });

  it('the Publish action becomes a safe-area-padded sticky bottom bar below md (phone width)', async () => {
    setViewport(PHONE_WIDTH);
    renderPanel();
    await lookUp(ADMIN_MEDIA_READY_ID);

    const bar = screen.getByRole('button', { name: /^publish$/i })
      .parentElement as HTMLElement;
    expect(bar.className).toContain('sticky');
    expect(bar.className).toContain('bottom-0');
    expect(bar.className).toContain('pb-safe');
  });
});

/**
 * Touch-target hardening (11C-R3, fix cycle 1): the media-id lookup input
 * carries the `min-h-11` floor class directly, and the "Look up"/
 * "Publish"/"Unpublish" buttons are migrated onto the shared `Button`
 * primitive, which bakes `min-h-11` into every variant/size.
 */
describe('ManageMediaPanel touch targets (11C-R3 fix cycle 1)', () => {
  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
  });

  afterEach(() => {
    setAccessTokenProvider(null);
    vi.restoreAllMocks();
  });

  it('the media-id input carries the min-h-11 touch-target floor', () => {
    renderPanel();

    expect(screen.getByLabelText(/media id/i).className).toContain(
      'min-h-11',
    );
  });

  it('the "Look up" button renders as the Button primitive (min-h-11)', () => {
    renderPanel();

    expect(
      screen.getByRole('button', { name: /look up/i }).className,
    ).toContain('min-h-11');
  });

  it('the Publish/Unpublish button renders as the Button primitive (min-h-11)', async () => {
    renderPanel();
    await lookUp(ADMIN_MEDIA_READY_ID);

    expect(
      screen.getByRole('button', { name: /^publish$/i }).className,
    ).toContain('min-h-11');
  });
});
