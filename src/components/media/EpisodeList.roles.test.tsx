import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AdminMediaDto } from '../../lib/api';
import {
  ADMIN_ROLE,
  SOCIAL_MEDIA_OPERATOR_ROLE,
} from '../../lib/auth/capabilities';
import { renderAtWidth } from '../../test/renderAtWidth';
import { EpisodeList, type EpisodeListProps } from './EpisodeList';

const PHONE_WIDTH = 375;

/**
 * Role-aware gating (11C-R5): `EpisodeList`'s Publish/Unpublish, "Edit
 * metadata", and the writable tier select are gated behind
 * `can('media:publish'|'media:unpublish'|'media:edit'|'media:setTier',
 * role)`. Per the approved policy map, `social_media_operator` is granted
 * ALL of these (they're content-ops actions, not destructive/
 * system-management ones) — so the operator sees exactly what admin sees
 * here. The meaningful contrast this suite proves is against an
 * unrecognized role, which the safe-default policy hides everything from.
 * `role` defaults to `"admin"` when omitted, matching every pre-11C-R5
 * render (see `EpisodeList.test.tsx`, unmodified by this slice).
 */

const PUBLISHED_EPISODE: AdminMediaDto = {
  id: 'video-published-1',
  seriesId: 'series-alpha',
  title: 'Alpha Beginnings',
  episodeNumber: 1,
  channelName: 'Test Channel',
  caption: 'Test caption',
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

function baseProps(
  overrides: Partial<EpisodeListProps> = {},
): EpisodeListProps {
  return {
    episodes: [PUBLISHED_EPISODE],
    pendingTransitionId: null,
    onTransition: vi.fn(),
    onEditMetadata: vi.fn(),
    pendingTierId: null,
    onTierChange: vi.fn(),
    ...overrides,
  };
}

describe('EpisodeList role gating (11C-R5, desktop table)', () => {
  it('shows Unpublish, Edit metadata, and the tier select for admin (explicit role)', () => {
    render(<EpisodeList {...baseProps({ role: ADMIN_ROLE })} />);

    expect(
      screen.getByRole('button', { name: /^unpublish$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /edit metadata/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/access override for alpha beginnings/i),
    ).toBeInTheDocument();
  });

  it('shows the same actions when no role prop is passed (defaults to admin)', () => {
    render(<EpisodeList {...baseProps()} />);

    expect(
      screen.getByRole('button', { name: /^unpublish$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /edit metadata/i }),
    ).toBeInTheDocument();
  });

  it('the social_media_operator role sees the SAME actions as admin — publish/unpublish/edit/setTier are content-ops actions, not destructive ones', () => {
    render(
      <EpisodeList {...baseProps({ role: SOCIAL_MEDIA_OPERATOR_ROLE })} />,
    );

    expect(
      screen.getByRole('button', { name: /^unpublish$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /edit metadata/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/access override for alpha beginnings/i),
    ).toBeInTheDocument();
  });

  it('an unrecognized role sees NO write actions — Publish/Unpublish, Edit metadata, and the tier select are all hidden', () => {
    render(<EpisodeList {...baseProps({ role: 'viewer' })} />);

    expect(
      screen.queryByRole('button', { name: /^(publish|unpublish)$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /edit metadata/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/access override for alpha beginnings/i),
    ).not.toBeInTheDocument();
  });

  it('the read-only effective-tier badge stays visible even for an unrecognized role (informational, not a write action)', () => {
    render(<EpisodeList {...baseProps({ role: 'viewer' })} />);

    expect(
      screen.getByLabelText(/effective access: free/i),
    ).toBeInTheDocument();
  });

  it('a null role (unauthenticated/unresolved) sees no write actions either', () => {
    render(<EpisodeList {...baseProps({ role: null })} />);

    const row = screen
      .getByText('Alpha Beginnings')
      .closest('tr') as HTMLElement;
    expect(
      within(row).queryByRole('button', { name: /edit metadata/i }),
    ).not.toBeInTheDocument();
  });
});

describe('EpisodeList role gating (11C-R5, phone card variant — proves EpisodeCard forwards role)', () => {
  it('shows Unpublish and Edit metadata in the card for the operator role, same as admin', () => {
    renderAtWidth(
      <EpisodeList {...baseProps({ role: SOCIAL_MEDIA_OPERATOR_ROLE })} />,
      PHONE_WIDTH,
    );

    const card = screen.getByRole('article');
    expect(
      within(card).getByRole('button', { name: /^unpublish$/i }),
    ).toBeInTheDocument();
    expect(
      within(card).getByRole('button', { name: /edit metadata/i }),
    ).toBeInTheDocument();
  });

  it('hides Unpublish, Edit metadata, and the tier select in the card for an unrecognized role', () => {
    renderAtWidth(
      <EpisodeList {...baseProps({ role: 'viewer' })} />,
      PHONE_WIDTH,
    );

    const card = screen.getByRole('article');
    expect(
      within(card).queryByRole('button', { name: /^(publish|unpublish)$/i }),
    ).not.toBeInTheDocument();
    expect(
      within(card).queryByRole('button', { name: /edit metadata/i }),
    ).not.toBeInTheDocument();
    expect(
      within(card).queryByLabelText(/access override for alpha beginnings/i),
    ).not.toBeInTheDocument();
    // Still shows the read-only badge.
    expect(
      within(card).getByLabelText(/effective access: free/i),
    ).toBeInTheDocument();
  });
});
