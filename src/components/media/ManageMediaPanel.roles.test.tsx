import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessTokenProvider } from '../../lib/api';
import { SOCIAL_MEDIA_OPERATOR_ROLE } from '../../lib/auth/capabilities';
import { createQueryClient } from '../../lib/query-client';
import { ADMIN_ACCESS_TOKEN, ADMIN_MEDIA_READY_ID } from '../../test/handlers';
import { ManageMediaPanel } from './ManageMediaPanel';

/**
 * Role-aware gating (11C-R5): `ManageMediaPanel`'s Publish/Unpublish
 * transition button is gated behind `can('media:publish'|'media:unpublish',
 * role)`. Per the approved policy map, both are content-ops actions — the
 * operator role is granted them, same as admin. The meaningful contrast
 * this suite proves is against an unrecognized role, which the
 * safe-default policy hides the transition button from entirely. `role`
 * defaults to `"admin"` when omitted, matching every pre-11C-R5 render (see
 * `ManageMediaPanel.responsive.test.tsx`, unmodified by this slice).
 */

function renderPanel(role?: string | null): void {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ManageMediaPanel role={role} />
    </QueryClientProvider>,
  );
}

async function lookUp(id: string): Promise<void> {
  fireEvent.change(screen.getByLabelText(/media id/i), {
    target: { value: id },
  });
  fireEvent.click(screen.getByRole('button', { name: /look up/i }));
  // Waits for the fetched detail view (present regardless of role/gating —
  // only the transition button itself is gated) rather than the Publish
  // button, so this helper also works for the "hidden" assertions below.
  await screen.findByText(id);
}

describe('ManageMediaPanel role gating (11C-R5)', () => {
  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
  });

  afterEach(() => {
    setAccessTokenProvider(null);
    vi.restoreAllMocks();
  });

  it('shows Publish for admin (explicit role)', async () => {
    renderPanel('admin');
    await lookUp(ADMIN_MEDIA_READY_ID);

    expect(
      await screen.findByRole('button', { name: /^publish$/i }),
    ).toBeInTheDocument();
  });

  it('shows Publish when no role prop is passed at all (defaults to admin)', async () => {
    renderPanel();
    await lookUp(ADMIN_MEDIA_READY_ID);

    expect(
      await screen.findByRole('button', { name: /^publish$/i }),
    ).toBeInTheDocument();
  });

  it('the social_media_operator role also sees Publish — publish/unpublish are content-ops actions, not destructive ones', async () => {
    renderPanel(SOCIAL_MEDIA_OPERATOR_ROLE);
    await lookUp(ADMIN_MEDIA_READY_ID);

    expect(
      await screen.findByRole('button', { name: /^publish$/i }),
    ).toBeInTheDocument();
  });

  it('hides the Publish button for an unrecognized role', async () => {
    renderPanel('viewer');
    await lookUp(ADMIN_MEDIA_READY_ID);

    expect(
      screen.queryByRole('button', { name: /^publish$/i }),
    ).not.toBeInTheDocument();
    // Falls back to the existing "no real transition available" copy —
    // this component only ever wraps the existing render in a `can(...)`
    // check, it does not add new UI states/messages (11C-R5 constraint).
    expect(
      screen.getByText(/no real transition is available/i),
    ).toBeInTheDocument();
  });
});
