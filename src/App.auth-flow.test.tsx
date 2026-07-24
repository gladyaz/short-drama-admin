import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';
import { getAccessToken, getRefreshToken } from './lib/auth/token-store';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  NON_ADMIN_EMAIL,
  NON_ADMIN_PASSWORD,
} from './test/handlers';

/**
 * End-to-end admin auth flows (11C-A2), driven entirely through the rendered
 * UI against the MSW-mocked backend in `src/test/handlers.ts`. These cover
 * the four required acceptance scenarios beyond the base unauthenticated
 * redirect already covered in `App.test.tsx`.
 */

async function fillAndSubmitLoginForm(email: string, password: string) {
  fireEvent.change(await screen.findByLabelText(/email/i), {
    target: { value: email },
  });
  fireEvent.change(screen.getByLabelText(/password/i), {
    target: { value: password },
  });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
}

describe('admin auth flows', () => {
  it('shows the not-authorized screen (not the dashboard) for a logged-in user whose /admin/whoami is 403', async () => {
    render(<App />);

    await fillAndSubmitLoginForm(NON_ADMIN_EMAIL, NON_ADMIN_PASSWORD);

    expect(
      await screen.findByRole('heading', { name: /admin access required/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /dashboard/i }),
    ).not.toBeInTheDocument();
  });

  it('shows an error and stores no token when login is rejected with invalid credentials', async () => {
    render(<App />);

    await fillAndSubmitLoginForm('wrong@example.com', 'wrong-password');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /invalid email or password/i,
    );
    // Still on the login screen, not redirected anywhere.
    expect(
      screen.getByRole('heading', { name: /admin login/i }),
    ).toBeInTheDocument();

    // No token was stored anywhere for a failed login attempt.
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it('reaches the dashboard for a valid admin login', async () => {
    render(<App />);

    await fillAndSubmitLoginForm(ADMIN_EMAIL, ADMIN_PASSWORD);

    expect(
      await screen.findByRole('heading', { name: /dashboard/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(ADMIN_EMAIL)).toBeInTheDocument();

    // A real session is now established: access token in memory, refresh
    // token persisted to sessionStorage (never localStorage).
    expect(getAccessToken()).not.toBeNull();
    expect(getRefreshToken()).not.toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it('logs the admin out, clearing both the in-memory access token and the sessionStorage refresh token', async () => {
    render(<App />);
    await fillAndSubmitLoginForm(ADMIN_EMAIL, ADMIN_PASSWORD);
    await screen.findByRole('heading', { name: /dashboard/i });

    fireEvent.click(screen.getByRole('button', { name: /log out/i }));

    expect(
      await screen.findByRole('heading', { name: /admin login/i }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(getAccessToken()).toBeNull();
    });
    expect(getRefreshToken()).toBeNull();
  });
});
