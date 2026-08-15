import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { SeriesWithCoverDto } from '../../lib/api';
import { SOCIAL_MEDIA_OPERATOR_ROLE } from '../../lib/auth/capabilities';
import { SeriesCard } from './SeriesCard';

/**
 * Role-aware gating (11C-R5): `SeriesCard`'s Delete/Archive/Edit actions are
 * gated behind `can('series:delete'|'series:archive'|'series:edit', role)`.
 * `role` is an optional prop (defaulting to `"admin"`) so this component can
 * be unit-tested standalone without standing up an `AuthProvider`/
 * `AuthContext` — see the prop's own doc on `SeriesCard.tsx`.
 */

const SERIES: SeriesWithCoverDto = {
  id: 'series-alpha',
  title: 'Alpha Beginnings',
  coverImageKey: null,
  coverUrl: null,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  archivedAt: null,
};

/** Stand-in for the signed R2 GET URL the backend mints. Never dereferenced. */
const SIGNED_COVER_URL =
  'https://storage.example/covers/series-alpha.jpg?signed=1';

const ARCHIVED_SERIES: SeriesWithCoverDto = {
  ...SERIES,
  archivedAt: '2026-06-01T00:00:00.000Z',
};

function renderCard(overrides: Partial<Parameters<typeof SeriesCard>[0]> = {}) {
  return render(
    <MemoryRouter>
      <SeriesCard
        series={SERIES}
        onEdit={vi.fn()}
        onArchive={vi.fn()}
        onUnarchive={vi.fn()}
        onDelete={vi.fn()}
        isArchiving={false}
        isUnarchiving={false}
        isDeleting={false}
        {...overrides}
      />
    </MemoryRouter>,
  );
}

describe('SeriesCard role gating (11C-R5)', () => {
  it('shows Edit, Archive, and Delete for an admin (explicit role="admin")', () => {
    renderCard({ role: 'admin' });

    expect(screen.getByRole('button', { name: /^edit$/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^archive$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^delete$/i }),
    ).toBeInTheDocument();
  });

  it('shows Edit, Archive, and Delete when no role prop is passed at all (defaults to admin — preserves pre-11C-R5 behavior)', () => {
    renderCard();

    expect(screen.getByRole('button', { name: /^edit$/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^archive$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^delete$/i }),
    ).toBeInTheDocument();
  });

  it('shows Edit but HIDES Archive and Delete for the social_media_operator role', () => {
    renderCard({ role: SOCIAL_MEDIA_OPERATOR_ROLE });

    expect(screen.getByRole('button', { name: /^edit$/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^archive$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^delete$/i }),
    ).not.toBeInTheDocument();
  });

  it('shows Unarchive but HIDES it for the operator on an already-archived series', () => {
    renderCard({ series: ARCHIVED_SERIES, role: 'admin' });
    expect(
      screen.getByRole('button', { name: /^unarchive$/i }),
    ).toBeInTheDocument();
  });

  it('hides Unarchive for the operator role on an already-archived series (still series:archive)', () => {
    renderCard({ series: ARCHIVED_SERIES, role: SOCIAL_MEDIA_OPERATOR_ROLE });
    expect(
      screen.queryByRole('button', { name: /unarchive/i }),
    ).not.toBeInTheDocument();
  });

  it('hides Edit, Archive, and Delete entirely for an unrecognized role (safe default)', () => {
    renderCard({ role: 'viewer' });

    expect(
      screen.queryByRole('button', { name: /^edit$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^archive$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^delete$/i }),
    ).not.toBeInTheDocument();
  });

  it('never enters the delete confirmation UI for the operator role, since the Delete trigger itself is hidden', () => {
    renderCard({ role: SOCIAL_MEDIA_OPERATOR_ROLE });

    expect(
      screen.queryByRole('button', { name: /confirm delete/i }),
    ).not.toBeInTheDocument();
  });

  it('still shows the "View episodes" link regardless of role (read-only navigation, not gated)', () => {
    renderCard({ role: SOCIAL_MEDIA_OPERATOR_ROLE });
    expect(
      screen.getByRole('link', { name: /view episodes/i }),
    ).toBeInTheDocument();
  });
});

/**
 * Poster presentation. `GET /admin/series` now returns `SeriesWithCoverDto`
 * with a signed `coverUrl`, so the card renders REAL artwork. These tests pin
 * the three states that matter operationally — no cover, cover, and a cover
 * whose URL fails to load — plus the rule that poster state is always stated
 * in words, never carried by imagery alone.
 */
describe('SeriesCard poster presentation', () => {
  const SERIES_WITH_COVER: SeriesWithCoverDto = {
    ...SERIES,
    coverImageKey: 'admin-series/series-alpha/cover/abc',
    coverUrl: SIGNED_COVER_URL,
  };

  function posterFrame(container: HTMLElement): HTMLElement | null {
    return container.querySelector('[data-poster-state]');
  }

  it('states "Not set" in words, and shows the placeholder, when coverUrl is null', () => {
    const { container } = renderCard();

    expect(screen.getByText('Poster')).toBeInTheDocument();
    expect(screen.getByText('Not set')).toBeInTheDocument();
    expect(posterFrame(container)).toHaveAttribute(
      'data-poster-state',
      'empty',
    );
    expect(container.querySelector('img')).toBeNull();
  });

  it('renders the real poster image from the signed coverUrl', () => {
    const { container } = renderCard({ series: SERIES_WITH_COVER });

    const image = container.querySelector('img');
    expect(image).not.toBeNull();
    expect(image).toHaveAttribute('src', SIGNED_COVER_URL);
    expect(screen.getByText('Uploaded')).toBeInTheDocument();
    expect(posterFrame(container)).toHaveAttribute('data-poster-state', 'set');
  });

  it('never renders the opaque storage key as text', () => {
    renderCard({ series: SERIES_WITH_COVER });

    expect(
      screen.queryByText('admin-series/series-alpha/cover/abc'),
    ).not.toBeInTheDocument();
  });

  it('falls back to the branded placeholder when the cover image fails to load', () => {
    const { container } = renderCard({ series: SERIES_WITH_COVER });

    const image = container.querySelector('img');
    expect(image).not.toBeNull();
    fireEvent.error(image!);

    // No broken-image icon: the <img> is dropped for the placeholder.
    expect(container.querySelector('img')).toBeNull();
    expect(posterFrame(container)).toHaveAttribute(
      'data-poster-state',
      'empty',
    );
  });

  it('keeps the rest of the card working when the cover image fails to load', () => {
    const { container } = renderCard({
      series: SERIES_WITH_COVER,
      role: 'admin',
    });

    fireEvent.error(container.querySelector('img')!);

    expect(
      screen.getByRole('heading', { name: 'Alpha Beginnings' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^edit$/i })).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /view episodes/i }),
    ).toBeInTheDocument();
  });

  it('keeps the frame at a fixed 2:3 ratio in both states', () => {
    const { container: withCover } = renderCard({ series: SERIES_WITH_COVER });
    const { container: withoutCover } = renderCard();

    for (const container of [withCover, withoutCover]) {
      expect(posterFrame(container)!.className).toContain('aspect-[2/3]');
      // `self-start` stops a taller flex sibling from overriding the ratio;
      // `overflow-hidden` + object-cover is what crops rather than stretches.
      expect(posterFrame(container)!.className).toContain('self-start');
      expect(posterFrame(container)!.className).toContain('overflow-hidden');
    }
  });

  it('keeps the decorative frame out of the accessibility tree, leaving the text row as the only announced channel', () => {
    const { container } = renderCard({ series: SERIES_WITH_COVER });

    expect(posterFrame(container)).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Poster')).toBeInTheDocument();
  });

  it('keeps title, ID, and every action usable when a cover exists (no poster-driven regression)', () => {
    renderCard({ series: SERIES_WITH_COVER, role: 'admin' });

    expect(
      screen.getByRole('heading', { name: 'Alpha Beginnings' }),
    ).toBeInTheDocument();
    expect(screen.getByText('ID: series-alpha')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^edit$/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^archive$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^delete$/i }),
    ).toBeInTheDocument();
  });

  it('renders an archived series that has a cover without crashing', () => {
    const { container } = renderCard({
      series: { ...SERIES_WITH_COVER, archivedAt: '2026-06-01T00:00:00.000Z' },
    });

    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(posterFrame(container)).toHaveAttribute('data-poster-state', 'set');
  });
});
