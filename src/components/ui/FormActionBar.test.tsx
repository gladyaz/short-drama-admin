import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderAtWidth } from '../../test/renderAtWidth';
import { FormActionBar } from './FormActionBar';

const PHONE_WIDTH = 375;
const DESKTOP_WIDTH = 1024;

describe('FormActionBar (11C-R3)', () => {
  it('renders children with the plain inline layout at the DEFAULT viewport (no width ever picked)', () => {
    render(
      <FormActionBar>
        <button type="submit">Save changes</button>
        <button type="button">Cancel</button>
      </FormActionBar>,
    );

    const bar = screen.getByRole('button', { name: /save changes/i })
      .parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
    expect(bar.className).toContain('flex');
  });

  it('renders the plain inline layout at desktop/md+ width', () => {
    renderAtWidth(
      <FormActionBar>
        <button type="submit">Save changes</button>
      </FormActionBar>,
      DESKTOP_WIDTH,
    );

    const bar = screen.getByRole('button', { name: /save changes/i })
      .parentElement as HTMLElement;
    expect(bar.className).not.toContain('sticky');
  });

  it('becomes a safe-area-padded sticky bottom bar below md (phone width)', () => {
    renderAtWidth(
      <FormActionBar>
        <button type="submit">Save changes</button>
      </FormActionBar>,
      PHONE_WIDTH,
    );

    const bar = screen.getByRole('button', { name: /save changes/i })
      .parentElement as HTMLElement;
    expect(bar.className).toContain('sticky');
    expect(bar.className).toContain('bottom-0');
    expect(bar.className).toContain('pb-safe');
  });

  it('still renders every child (nothing is dropped by the sticky variant)', () => {
    renderAtWidth(
      <FormActionBar>
        <button type="submit">Save changes</button>
        <button type="button">Cancel</button>
      </FormActionBar>,
      PHONE_WIDTH,
    );

    expect(
      screen.getByRole('button', { name: /save changes/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /cancel/i }),
    ).toBeInTheDocument();
  });

  it('merges a caller-supplied className', () => {
    render(
      <FormActionBar className="mt-2">
        <button type="submit">Save changes</button>
      </FormActionBar>,
    );

    const bar = screen.getByRole('button', { name: /save changes/i })
      .parentElement as HTMLElement;
    expect(bar.className).toContain('mt-2');
  });
});
