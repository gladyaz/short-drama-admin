import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App', () => {
  it('mounts the app root (error boundary + QueryClient + Router + auth) and redirects an unauthenticated visitor to /login instead of the protected dashboard', async () => {
    render(<App />);

    // With no refresh token in sessionStorage, the auth provider settles to
    // "unauthenticated" and RequireAdmin redirects "/" to "/login" — proving
    // the protected route is not reachable without a session, and that the
    // full provider/router tree mounts end-to-end.
    expect(
      await screen.findByRole('heading', { name: /admin login/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /dashboard/i }),
    ).not.toBeInTheDocument();
  });
});
