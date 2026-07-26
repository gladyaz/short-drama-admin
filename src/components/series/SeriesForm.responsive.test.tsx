import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderAtWidth } from '../../test/renderAtWidth';
import { SeriesForm } from './SeriesForm';

const PHONE_WIDTH = 375;
const DESKTOP_WIDTH = 1024;

/**
 * Responsive hardening (11C-R3): the form was already single-column (no
 * `grid-cols-*` row), the shared `Button` primitive for Create/Save/Cancel,
 * and a phone-only sticky action bar. Kept in a separate file from
 * `SeriesForm.test.tsx` so the original real-POST/PATCH/validation suite (6
 * tests) stays byte-for-byte unedited.
 */
describe('SeriesForm responsive hardening (11C-R3)', () => {
  it('every field is stacked in a single column (no grid-cols row)', () => {
    render(<SeriesForm mode="create" onClose={() => {}} onSaved={() => {}} />);

    const form = screen.getByLabelText(/series id/i).closest('form');
    expect(form?.querySelector('[class*="grid-cols"]')).toBeNull();
  });

  it('Create series / Cancel use the shared Button primitive (>= 44px touch target)', () => {
    render(<SeriesForm mode="create" onClose={() => {}} onSaved={() => {}} />);

    expect(
      screen.getByRole('button', { name: /create series/i }).className,
    ).toContain('min-h-11');
    expect(
      screen.getByRole('button', { name: /cancel/i }).className,
    ).toContain('min-h-11');
  });

  it('text inputs use a >= 44px comfortable touch height', () => {
    render(<SeriesForm mode="create" onClose={() => {}} onSaved={() => {}} />);

    expect(screen.getByLabelText(/series id/i).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/^title$/i).className).toContain(
      'min-h-11',
    );
  });

  it('the action row is inline (not sticky) at the DEFAULT viewport', () => {
    render(<SeriesForm mode="create" onClose={() => {}} onSaved={() => {}} />);

    const bar = screen.getByRole('button', { name: /create series/i })
      .parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
  });

  it('the action row is inline (not sticky) at sm/md+ (desktop) width', () => {
    renderAtWidth(
      <SeriesForm mode="create" onClose={() => {}} onSaved={() => {}} />,
      DESKTOP_WIDTH,
    );

    const bar = screen.getByRole('button', { name: /create series/i })
      .parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
  });

  it('the action row becomes a safe-area-padded sticky bottom bar below md (phone width)', () => {
    renderAtWidth(
      <SeriesForm mode="create" onClose={() => {}} onSaved={() => {}} />,
      PHONE_WIDTH,
    );

    const bar = screen.getByRole('button', { name: /create series/i })
      .parentElement as HTMLElement;
    expect(bar.className).toContain('sticky');
    expect(bar.className).toContain('bottom-0');
    expect(bar.className).toContain('pb-safe');
  });
});
