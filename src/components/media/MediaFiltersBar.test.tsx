import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_MEDIA_FILTERS } from '../../lib/media/media-filters';
import { renderAtWidth } from '../../test/renderAtWidth';
import { MediaFiltersBar } from './MediaFiltersBar';

const PHONE_WIDTH = 375;
const DESKTOP_WIDTH = 1024;

describe('MediaFiltersBar collapsible toolbar (11C-R3)', () => {
  it('renders every filter control expanded, with no toggle, at the DEFAULT viewport (no width ever picked)', () => {
    render(
      <MediaFiltersBar filters={EMPTY_MEDIA_FILTERS} onChange={vi.fn()} />,
    );

    expect(screen.getByLabelText(/search episodes/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/filter by status/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/filter by access override/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /show filters/i }),
    ).not.toBeInTheDocument();
  });

  it('renders every filter control expanded at sm/md+ (desktop) width', () => {
    renderAtWidth(
      <MediaFiltersBar filters={EMPTY_MEDIA_FILTERS} onChange={vi.fn()} />,
      DESKTOP_WIDTH,
    );

    expect(screen.getByLabelText(/search episodes/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /show filters/i }),
    ).not.toBeInTheDocument();
  });

  it('collapses the filter controls behind a "Show filters" toggle below md (phone width)', () => {
    renderAtWidth(
      <MediaFiltersBar filters={EMPTY_MEDIA_FILTERS} onChange={vi.fn()} />,
      PHONE_WIDTH,
    );

    expect(
      screen.getByRole('button', { name: /show filters/i }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/search episodes/i)).not.toBeInTheDocument();
  });

  it('expands the filter controls on tap, and every control stays fully usable', () => {
    const onChange = vi.fn();
    renderAtWidth(
      <MediaFiltersBar filters={EMPTY_MEDIA_FILTERS} onChange={onChange} />,
      PHONE_WIDTH,
    );

    fireEvent.click(screen.getByRole('button', { name: /show filters/i }));

    expect(screen.getByLabelText(/search episodes/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /hide filters/i }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/search episodes/i), {
      target: { value: 'vault' },
    });
    expect(onChange).toHaveBeenCalledWith({
      ...EMPTY_MEDIA_FILTERS,
      search: 'vault',
    });
  });

  it('collapses again when the toggle is tapped a second time', () => {
    renderAtWidth(
      <MediaFiltersBar filters={EMPTY_MEDIA_FILTERS} onChange={vi.fn()} />,
      PHONE_WIDTH,
    );

    const toggle = screen.getByRole('button', { name: /show filters/i });
    fireEvent.click(toggle);
    expect(screen.getByLabelText(/search episodes/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /hide filters/i }));
    expect(screen.queryByLabelText(/search episodes/i)).not.toBeInTheDocument();
  });

  it('the toggle exposes aria-expanded reflecting its current state', () => {
    renderAtWidth(
      <MediaFiltersBar filters={EMPTY_MEDIA_FILTERS} onChange={vi.fn()} />,
      PHONE_WIDTH,
    );

    const toggle = screen.getByRole('button', { name: /show filters/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(
      screen.getByRole('button', { name: /hide filters/i }),
    ).toHaveAttribute('aria-expanded', 'true');
  });
});

/**
 * Touch-target hardening (11C-R3, fix cycle 1): every filter control carries
 * the `min-h-11` floor class directly, and "Clear filters" is migrated onto
 * the shared `Button` primitive, which bakes `min-h-11` into every
 * variant/size.
 */
describe('MediaFiltersBar touch targets (11C-R3 fix cycle 1)', () => {
  it('every filter control carries the min-h-11 touch-target floor', () => {
    render(
      <MediaFiltersBar filters={EMPTY_MEDIA_FILTERS} onChange={vi.fn()} />,
    );

    expect(screen.getByLabelText(/search episodes/i).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/filter by status/i).className).toContain(
      'min-h-11',
    );
    expect(
      screen.getByLabelText(/filter by access override/i).className,
    ).toContain('min-h-11');
    expect(screen.getByLabelText(/filter by category/i).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/filter by series id/i).className).toContain(
      'min-h-11',
    );
  });

  it('the "Clear filters" button renders as the Button primitive (min-h-11)', () => {
    render(
      <MediaFiltersBar
        filters={{ ...EMPTY_MEDIA_FILTERS, search: 'vault' }}
        onChange={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: /clear filters/i }).className,
    ).toContain('min-h-11');
  });
});
