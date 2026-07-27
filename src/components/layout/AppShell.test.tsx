import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../context/AuthContext';
import { AppShell } from './AppShell';

/**
 * AppShell hardening (11C-R1): the shell root and `<main>` keep
 * `overflow-x-hidden` (no horizontal page scroll), and `<main>` gains
 * bottom/left/right safe-area padding so page content clears the home
 * indicator / side cutouts, without disturbing the existing visual
 * `px-4 py-6 sm:px-6 lg:px-8` content padding (see the "why a nested div"
 * comment in `AppShell.tsx`).
 */
function renderShell() {
  const authValue: AuthContextValue = {
    status: 'ready',
    user: { id: 'user-1', email: 'admin@example.com' },
    isAuthenticated: true,
    isAdmin: true,
    role: 'admin',
    login: vi.fn(),
    logout: vi.fn(),
  };

  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<AppShell />}>
            <Route index element={<div>Page content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('AppShell', () => {
  it('renders the routed page content through the nested Outlet', () => {
    renderShell();

    expect(screen.getByText('Page content')).toBeInTheDocument();
  });

  it('keeps overflow-x-hidden on both the shell root and <main> (no horizontal page scroll)', () => {
    renderShell();

    const main = screen.getByText('Page content').closest('main');
    expect(main).not.toBeNull();
    expect(main?.className).toContain('overflow-x-hidden');

    // The shell root is `<main>`'s great-grandparent: main -> flex column -> shell root.
    const shellRoot = main?.parentElement?.parentElement;
    expect(shellRoot?.className).toContain('overflow-x-hidden');
  });

  it('applies bottom/left/right safe-area padding to <main> itself', () => {
    renderShell();

    const main = screen.getByText('Page content').closest('main');
    expect(main?.className).toContain('pb-safe');
    expect(main?.className).toContain('pl-safe');
    expect(main?.className).toContain('pr-safe');
  });

  it('preserves the existing visual content padding on an inner wrapper (not zeroed out by the safe-area utilities)', () => {
    renderShell();

    const contentWrapper = screen.getByText('Page content').parentElement;
    expect(contentWrapper?.className).toContain('px-4');
    expect(contentWrapper?.className).toContain('py-6');
    expect(contentWrapper?.className).toContain('sm:px-6');
    expect(contentWrapper?.className).toContain('lg:px-8');
  });
});
