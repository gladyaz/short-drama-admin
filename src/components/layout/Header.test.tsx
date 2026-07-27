import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../context/AuthContext';
import { renderAtWidth } from '../../test/renderAtWidth';
import { Header } from './Header';

/**
 * Header responsive/a11y hardening (11C-R1): the hamburger and logout
 * controls now render via the shared `IconButton`/`Button` primitives
 * (>=44px touch targets), the header carries top/right safe-area padding,
 * and the hamburger is genuinely absent from the accessibility tree once the
 * sidebar becomes persistent (`md`+) — driven by the same `useMediaQuery`
 * breakpoint `Sidebar` uses, not just the `md:hidden` class (jsdom applies no
 * CSS, so a class-only hide is never assertable).
 */
function buildAuthValue(
  overrides: Partial<AuthContextValue> = {},
): AuthContextValue {
  return {
    status: 'ready',
    user: { id: 'user-1', email: 'admin@example.com' },
    isAuthenticated: true,
    isAdmin: true,
    role: 'admin',
    login: vi.fn(),
    logout: vi.fn(),
    ...overrides,
  };
}

describe('Header', () => {
  it('renders the hamburger as an IconButton (>=44px) with the expected aria wiring, below md', () => {
    const authValue = buildAuthValue();
    renderAtWidth(
      <AuthContext.Provider value={authValue}>
        <Header isSidebarOpen={false} onToggleSidebar={vi.fn()} />
      </AuthContext.Provider>,
      375,
    );

    const toggle = screen.getByRole('button', {
      name: /toggle navigation menu/i,
    });
    expect(toggle.className).toContain('min-h-11');
    expect(toggle.className).toContain('min-w-11');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'admin-sidebar');
  });

  it('the hamburger toggle click still calls onToggleSidebar', () => {
    const onToggleSidebar = vi.fn();
    const authValue = buildAuthValue();
    renderAtWidth(
      <AuthContext.Provider value={authValue}>
        <Header isSidebarOpen={false} onToggleSidebar={onToggleSidebar} />
      </AuthContext.Provider>,
      375,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /toggle navigation menu/i }),
    );

    expect(onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('the hamburger is absent from the accessibility tree once the sidebar is persistent (md+)', () => {
    const authValue = buildAuthValue();
    renderAtWidth(
      <AuthContext.Provider value={authValue}>
        <Header isSidebarOpen={false} onToggleSidebar={vi.fn()} />
      </AuthContext.Provider>,
      1024,
    );

    expect(
      screen.queryByRole('button', { name: /toggle navigation menu/i }),
    ).not.toBeInTheDocument();
  });

  it('renders logout as a Button primitive (>=44px) that still calls useAuth().logout', () => {
    const authValue = buildAuthValue();
    render(
      <AuthContext.Provider value={authValue}>
        <Header isSidebarOpen={false} onToggleSidebar={vi.fn()} />
      </AuthContext.Provider>,
    );

    const logoutButton = screen.getByRole('button', { name: /log out/i });
    expect(logoutButton.className).toContain('min-h-11');
    expect(logoutButton).toHaveAttribute('type', 'button');

    fireEvent.click(logoutButton);
    expect(authValue.logout).toHaveBeenCalledTimes(1);
  });

  it('applies top/right safe-area padding to the header', () => {
    const authValue = buildAuthValue();
    render(
      <AuthContext.Provider value={authValue}>
        <Header isSidebarOpen={false} onToggleSidebar={vi.fn()} />
      </AuthContext.Provider>,
    );

    const header = screen.getByText('Log out').closest('header');
    expect(header).not.toBeNull();
    expect(header?.className).toContain('pt-safe');
    expect(header?.className).toContain('pr-safe');
  });

  it('still shows the signed-in admin email, truncating', () => {
    const authValue = buildAuthValue();
    render(
      <AuthContext.Provider value={authValue}>
        <Header isSidebarOpen={false} onToggleSidebar={vi.fn()} />
      </AuthContext.Provider>,
    );

    const email = screen.getByText('admin@example.com');
    expect(email.className).toContain('truncate');
  });
});
