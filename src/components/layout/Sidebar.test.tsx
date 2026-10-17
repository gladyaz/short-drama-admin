import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { renderAtWidth } from '../../test/renderAtWidth';
import { setViewport } from '../../test/matchMedia';
import { NAV_ITEMS } from './nav-items';
import { Sidebar } from './Sidebar';

/**
 * Sidebar responsive/a11y hardening (11C-R1): the drawer/persistent boundary
 * moved from `lg` to `md`, nav links are now >=44px touch targets, the
 * sidebar carries safe-area padding, and the drawer (below `md`, open) gains
 * dialog semantics (`role="dialog"`, `aria-modal`, initial focus, a Tab
 * focus trap, `Esc`-to-close) that must NOT apply once the sidebar is
 * persistent (`md`+).
 *
 * `renderAtWidth`/`setViewport` drive the `matchMedia` shim (jsdom applies no
 * CSS at all, so only the JS-level `useMediaQuery` branch — not the `md:`
 * classes — is assertable here).
 */
function renderSidebar(isOpen: boolean, onClose = vi.fn()) {
  return render(
    <MemoryRouter>
      <Sidebar isOpen={isOpen} onClose={onClose} />
    </MemoryRouter>,
  );
}

describe('Sidebar', () => {
  it('is a plain navigation landmark (not a dialog) while closed, at any viewport', () => {
    renderSidebar(false);

    expect(
      screen.getByRole('navigation', { name: /primary/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument();
  });

  it('flips the persistent/drawer boundary to the md class tier, not lg', () => {
    renderSidebar(false);

    const nav = screen.getByRole('navigation', { name: /primary/i });
    expect(nav.className).toContain('md:static');
    expect(nav.className).toContain('md:z-auto');
    expect(nav.className).toContain('md:translate-x-0');
    expect(nav.className).not.toMatch(/\blg:static\b/);
    expect(nav.className).not.toMatch(/\blg:translate-x-0\b/);
  });

  it('gives every nav link a >=44px touch target', () => {
    renderSidebar(false);

    for (const name of [/^dashboard$/i, /^series$/i, /episodes \/ media/i]) {
      expect(screen.getByRole('link', { name }).className).toContain(
        'min-h-11',
      );
    }
  });

  it('keeps the active/hover styling hooks: the active link gets the active classes, inactive links keep the hover classes', () => {
    renderSidebar(false);

    // The `MemoryRouter` default entry is `/`, so "Dashboard" (`end: true`)
    // is the active link and the others are inactive.
    const dashboardLink = screen.getByRole('link', { name: /^dashboard$/i });
    expect(dashboardLink.className).toContain('bg-primary/15');
    expect(dashboardLink.className).toContain('text-primary');

    const seriesLink = screen.getByRole('link', { name: /^series$/i });
    expect(seriesLink.className).toContain('hover:bg-surface-muted');
    expect(seriesLink.className).not.toContain('bg-primary/15');
  });

  it('applies safe-area padding (top/bottom/left insets) to the sidebar container', () => {
    renderSidebar(false);

    const nav = screen.getByRole('navigation', { name: /primary/i });
    expect(nav.className).toContain('pt-safe');
    expect(nav.className).toContain('pb-safe');
    expect(nav.className).toContain('pl-safe');
  });

  it('below md, an open drawer is a modal dialog with a backdrop and moves focus to the first nav link', () => {
    renderAtWidth(
      <MemoryRouter>
        <Sidebar isOpen onClose={vi.fn()} />
      </MemoryRouter>,
      375,
    );

    const dialog = screen.getByRole('dialog', { name: /primary/i });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('sidebar-backdrop')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^dashboard$/i })).toHaveFocus();
  });

  it('Esc closes the open drawer below md', () => {
    const onClose = vi.fn();
    renderAtWidth(
      <MemoryRouter>
        <Sidebar isOpen onClose={onClose} />
      </MemoryRouter>,
      375,
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('traps Tab focus within the open drawer below md (wraps last -> first and first -> last)', () => {
    renderAtWidth(
      <MemoryRouter>
        <Sidebar isOpen onClose={vi.fn()} />
      </MemoryRouter>,
      375,
    );

    const dashboardLink = screen.getByRole('link', { name: /^dashboard$/i });
    // The LAST nav item, whatever it is — the trap wraps from it to the first.
    const lastLink = screen.getByRole('link', {
      name: NAV_ITEMS[NAV_ITEMS.length - 1]?.label,
    });

    lastLink.focus();
    expect(lastLink).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(dashboardLink).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(lastLink).toHaveFocus();
  });

  it('at md+, dialog semantics do not apply even if isOpen is true: no dialog role, no aria-modal, no backdrop, and Esc is a no-op', () => {
    const onClose = vi.fn();
    renderAtWidth(
      <MemoryRouter>
        <Sidebar isOpen onClose={onClose} />
      </MemoryRouter>,
      1024,
    );

    expect(
      screen.getByRole('navigation', { name: /primary/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a resize from phone width to md+ while open drops dialog semantics (matchMedia-driven, not just isOpen)', () => {
    renderAtWidth(
      <MemoryRouter>
        <Sidebar isOpen onClose={vi.fn()} />
      </MemoryRouter>,
      375,
    );
    expect(
      screen.getByRole('dialog', { name: /primary/i }),
    ).toBeInTheDocument();

    act(() => {
      setViewport(1024);
    });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: /primary/i }),
    ).toBeInTheDocument();
  });
});
