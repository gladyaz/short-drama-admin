import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { ADMIN_EMAIL, ADMIN_PASSWORD } from './test/handlers';

/**
 * Dashboard shell integration (11C-A3), driven through the rendered UI
 * against the MSW-mocked backend, mirroring the pattern in
 * `App.auth-flow.test.tsx`. Covers: the shell renders for an authenticated
 * admin (nav items, header email, logout control), and the mobile sidebar
 * toggle opens/closes the nav drawer.
 */

async function loginAsAdmin(): Promise<void> {
  render(<App />);

  fireEvent.change(await screen.findByLabelText(/email/i), {
    target: { value: ADMIN_EMAIL },
  });
  fireEvent.change(screen.getByLabelText(/password/i), {
    target: { value: ADMIN_PASSWORD },
  });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

  await screen.findByRole('heading', { name: /dashboard/i });
}

describe('authenticated dashboard shell', () => {
  // `BrowserRouter` reads real `window.location`, which persists across
  // tests within this file (unlike the per-test-file jsdom instance) — reset
  // it before each test so a prior test's in-app navigation (e.g. to
  // `/media`) can't leak into the next test's fresh `<App />` mount.
  beforeEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('renders the nav shell for a signed-in admin: primary nav entries, the header showing the admin email, and a logout control', async () => {
    await loginAsAdmin();

    const nav = screen.getByRole('navigation', { name: /primary/i });
    expect(
      within(nav).getByRole('link', { name: /^dashboard$/i }),
    ).toBeInTheDocument();
    expect(
      within(nav).getByRole('link', { name: /^series$/i }),
    ).toBeInTheDocument();
    expect(
      within(nav).getByRole('link', { name: /episodes \/ media/i }),
    ).toBeInTheDocument();

    expect(screen.getByText(ADMIN_EMAIL)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /log out/i }),
    ).toBeInTheDocument();
  });

  it('navigates to the Series page (real content, 11C-A4) and the Episodes/Media page (real content, 11C-A5) via the nav', async () => {
    await loginAsAdmin();

    fireEvent.click(screen.getByRole('link', { name: /^series$/i }));
    // Series (11C-A4) fetches the real feed via TanStack Query, so the
    // heading only appears once that resolves — `findByRole` waits for it.
    expect(
      await screen.findByRole('heading', { name: /^series$/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /episodes \/ media/i }));
    // Episodes/Media (11C-A5) also fetches the real feed via TanStack Query.
    expect(
      await screen.findByRole('heading', { name: /episodes \/ media/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
    expect(screen.queryByText(/coming in 11c-a5/i)).not.toBeInTheDocument();
  });

  it('opens and closes the mobile sidebar drawer via the header toggle', async () => {
    await loginAsAdmin();

    const toggle = screen.getByRole('button', {
      name: /toggle navigation menu/i,
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('sidebar-backdrop')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument();

    // Clicking the backdrop itself also closes the drawer.
    fireEvent.click(toggle);
    fireEvent.click(screen.getByTestId('sidebar-backdrop'));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument();
  });
});
