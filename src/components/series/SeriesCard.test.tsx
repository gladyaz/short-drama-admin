import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { SeriesDto } from '../../lib/api';
import { SOCIAL_MEDIA_OPERATOR_ROLE } from '../../lib/auth/capabilities';
import { SeriesCard } from './SeriesCard';

/**
 * Role-aware gating (11C-R5): `SeriesCard`'s Delete/Archive/Edit actions are
 * gated behind `can('series:delete'|'series:archive'|'series:edit', role)`.
 * `role` is an optional prop (defaulting to `"admin"`) so this component can
 * be unit-tested standalone without standing up an `AuthProvider`/
 * `AuthContext` — see the prop's own doc on `SeriesCard.tsx`.
 */

const SERIES: SeriesDto = {
  id: 'series-alpha',
  title: 'Alpha Beginnings',
  coverImageKey: null,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  archivedAt: null,
};

const ARCHIVED_SERIES: SeriesDto = {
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
 * Poster presentation. The admin API exposes only `coverImageKey` (an opaque
 * R2 key), never a signed URL — see `docs/series-poster-contract-gap.md` — so
 * these tests pin the honest behavior: poster status stated in words in both
 * states, and never a fabricated image.
 */
describe('SeriesCard poster presentation', () => {
  const SERIES_WITH_COVER: SeriesDto = {
    ...SERIES,
    coverImageKey: 'covers/series-alpha.jpg',
  };

  function posterFrame(container: HTMLElement): HTMLElement | null {
    return container.querySelector('[data-poster-state]');
  }

  it('states "Not set" in words, and marks the frame empty, when the series has no cover', () => {
    const { container } = renderCard();

    expect(screen.getByText('Poster key')).toBeInTheDocument();
    expect(screen.getByText('Not set')).toBeInTheDocument();
    expect(posterFrame(container)).toHaveAttribute(
      'data-poster-state',
      'empty',
    );
  });

  it('shows the storage key in words, and marks the frame set, when a cover key exists', () => {
    const { container } = renderCard({ series: SERIES_WITH_COVER });

    expect(screen.getByText('covers/series-alpha.jpg')).toBeInTheDocument();
    expect(screen.queryByText('Not set')).not.toBeInTheDocument();
    expect(posterFrame(container)).toHaveAttribute('data-poster-state', 'set');
  });

  it('keeps the decorative frame out of the accessibility tree, leaving the text row as the only announced channel', () => {
    const { container } = renderCard({ series: SERIES_WITH_COVER });

    expect(posterFrame(container)).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Poster key')).toBeInTheDocument();
  });

  it('never renders an <img> element, since a storage key is not a usable image URL', () => {
    const { container } = renderCard({ series: SERIES_WITH_COVER });

    expect(container.querySelector('img')).toBeNull();
  });

  it('keeps title, ID, and every action usable when a cover key is present (no poster-driven regression)', () => {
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

  it('keeps the frame and the text row in agreement for a whitespace-only cover key', () => {
    const { container } = renderCard({
      series: { ...SERIES, coverImageKey: '   ' },
    });

    // Both must read "no poster" — a blank-looking key beside a "poster set"
    // frame would be a contradiction the admin cannot resolve.
    expect(posterFrame(container)).toHaveAttribute(
      'data-poster-state',
      'empty',
    );
    expect(screen.getByText('Not set')).toBeInTheDocument();
  });

  it('renders without crashing for an archived series that has a cover key', () => {
    const { container } = renderCard({
      series: { ...SERIES_WITH_COVER, archivedAt: '2026-06-01T00:00:00.000Z' },
    });

    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(posterFrame(container)).toHaveAttribute('data-poster-state', 'set');
  });
});
