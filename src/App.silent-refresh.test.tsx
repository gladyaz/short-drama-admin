import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import App from './App';
import { setRefreshToken } from './lib/auth/token-store';
import {
  ADMIN_EMAIL,
  ADMIN_REFRESH_TOKEN,
  ADMIN_USER_ID,
  ROTATED_ADMIN_ACCESS_TOKEN,
  ROTATED_ADMIN_REFRESH_TOKEN,
} from './test/handlers';
import { server } from './test/server';

describe('silent refresh on load', () => {
  it('shows a loading state (not the login page) while a returning session is restored, then reaches the dashboard, refreshing exactly once', async () => {
    let refreshCallCount = 0;
    let resolveRefresh: (() => void) | undefined;
    const refreshGate = new Promise<void>((resolve) => {
      resolveRefresh = resolve;
    });

    server.use(
      http.post('*/auth/refresh', async () => {
        refreshCallCount += 1;
        await refreshGate;
        return HttpResponse.json(
          {
            user: {
              id: ADMIN_USER_ID,
              email: ADMIN_EMAIL,
              displayName: 'Admin',
            },
            accessToken: ROTATED_ADMIN_ACCESS_TOKEN,
            refreshToken: ROTATED_ADMIN_REFRESH_TOKEN,
          },
          { status: 200 },
        );
      }),
    );

    // Simulate a returning session: a refresh token already sits in
    // sessionStorage before the app mounts (as it would after a page reload).
    setRefreshToken(ADMIN_REFRESH_TOKEN);

    render(<App />);

    // While the silent refresh is in flight, neither the login form nor the
    // dashboard should render — only the loading state — so a returning
    // admin never sees a login-page flash.
    expect(
      screen.getByRole('status', { name: /checking your session/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /admin login/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /dashboard/i }),
    ).not.toBeInTheDocument();

    resolveRefresh?.();

    expect(
      await screen.findByRole('heading', { name: /dashboard/i }),
    ).toBeInTheDocument();
    expect(refreshCallCount).toBe(1);
  });
});
