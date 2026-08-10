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
