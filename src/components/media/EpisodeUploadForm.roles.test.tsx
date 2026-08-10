import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ADMIN_ROLE,
  SOCIAL_MEDIA_OPERATOR_ROLE,
} from '../../lib/auth/capabilities';
import { EpisodeUploadForm } from './EpisodeUploadForm';

/**
 * Role-aware gating (11C-R5): `EpisodeUploadForm`'s "Create draft & start
 * upload" submit is gated behind `can('media:upload', role)`. Per the
 * approved policy map, `media:upload` is a content-ops action — the
 * operator role is granted it, same as admin. The meaningful contrast this
 * suite proves is against an unrecognized role, which the safe-default
 * policy hides the submit from entirely (and the `handleSubmit` guard
 * refuses to call the create-draft API even if the form is submitted by
 * another means, e.g. Enter-in-a-text-field). `role` defaults to `"admin"`
 * when omitted, matching every pre-11C-R5 render (see
 * `EpisodeUploadForm.test.tsx`/`.responsive.test.tsx`, unmodified by this
 * slice).
 */

describe('EpisodeUploadForm role gating (11C-R5)', () => {
  it('shows "Create draft & start upload" for admin (explicit role)', () => {
    render(<EpisodeUploadForm onClose={() => {}} role={ADMIN_ROLE} />);

    expect(
      screen.getByRole('button', { name: /create draft & start upload/i }),
    ).toBeInTheDocument();
  });

  it('shows the submit when no role prop is passed at all (defaults to admin)', () => {
    render(<EpisodeUploadForm onClose={() => {}} />);

    expect(
      screen.getByRole('button', { name: /create draft & start upload/i }),
    ).toBeInTheDocument();
  });

  it('the social_media_operator role also sees the submit — uploading is a content-ops action, not a destructive one', () => {
    render(
      <EpisodeUploadForm
        onClose={() => {}}
        role={SOCIAL_MEDIA_OPERATOR_ROLE}
      />,
    );

    expect(
      screen.getByRole('button', { name: /create draft & start upload/i }),
    ).toBeInTheDocument();
  });

  it('hides the submit for an unrecognized role, while keeping Cancel available', () => {
    render(<EpisodeUploadForm onClose={() => {}} role="viewer" />);

    expect(
      screen.queryByRole('button', { name: /create draft & start upload/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^cancel$/i }),
    ).toBeInTheDocument();
  });

  it('refuses to call the create-draft API even if the form is submitted directly (defense in depth) for an unauthorized role', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = render(
      <EpisodeUploadForm onClose={() => {}} role="viewer" />,
    );

    const form = container.querySelector('form') as HTMLFormElement;
    fireEvent.submit(form);

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
