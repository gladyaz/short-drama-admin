import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  ADMIN_REFRESH_TOKEN,
  NON_ADMIN_EMAIL,
  NON_ADMIN_PASSWORD,
} from '../test/handlers';
import { setRefreshToken } from '../lib/auth/token-store';
import { useAuth } from './AuthContext';
import { AuthProvider } from './AuthProvider';

/**
 * `role` exposure (11C-R5): `AuthProvider` now populates `role` (the raw
 * `GET /admin/whoami` role string) alongside the existing `isAdmin`
 * derivation, so the dormant `can(action, role)` capability policy
 * (`src/lib/auth/capabilities.ts`) has something real to read once a
 * session is established. `isAdmin` remains the sole admission check
 * `RequireAdmin` uses — unchanged by this slice, see `App.auth-flow.test.tsx`.
 */

function AuthProbe() {
  const { status, isAdmin, role, login, logout } = useAuth();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="is-admin">{String(isAdmin)}</span>
      <span data-testid="role">{role === null ? 'null' : role}</span>
      <button
        type="button"
        onClick={() => void login(ADMIN_EMAIL, ADMIN_PASSWORD)}
      >
        login as admin
      </button>
      <button
        type="button"
        onClick={() => void login(NON_ADMIN_EMAIL, NON_ADMIN_PASSWORD)}
      >
        login as non-admin
      </button>
      <button type="button" onClick={() => void logout()}>
        log out
      </button>
    </div>
  );
}

function renderProbe(): void {
  render(
    <AuthProvider>
      <AuthProbe />
    </AuthProvider>,
  );
}

describe('AuthProvider role exposure (11C-R5)', () => {
  it('starts with role null (no session yet)', async () => {
    renderProbe();

    await screen.findByText('ready', { selector: '[data-testid="status"]' });
    expect(screen.getByTestId('role')).toHaveTextContent('null');
    expect(screen.getByTestId('is-admin')).toHaveTextContent('false');
  });

  it('populates role="admin" (and isAdmin=true) after a real admin login', async () => {
    renderProbe();
    await screen.findByText('ready', { selector: '[data-testid="status"]' });

    fireEvent.click(screen.getByRole('button', { name: /login as admin/i }));

    await screen.findByText('admin', { selector: '[data-testid="role"]' });
    expect(screen.getByTestId('is-admin')).toHaveTextContent('true');
  });

  it('leaves role null for a non-admin login — whoami is refused with 403 before any role is ever returned', async () => {
    renderProbe();
    await screen.findByText('ready', { selector: '[data-testid="status"]' });

    fireEvent.click(
      screen.getByRole('button', { name: /login as non-admin/i }),
    );

    // isAdmin flips to false (as it always has); role stays null rather than
    // ever observing the non-admin caller's real backend role, which
    // `AdminGuard` never returns to the client — see `capabilities.ts`'s
    // module doc.
    await screen.findByText('false', { selector: '[data-testid="is-admin"]' });
    expect(screen.getByTestId('role')).toHaveTextContent('null');
  });

  it('resets role to null on logout', async () => {
    renderProbe();
    await screen.findByText('ready', { selector: '[data-testid="status"]' });
    fireEvent.click(screen.getByRole('button', { name: /login as admin/i }));
    await screen.findByText('admin', { selector: '[data-testid="role"]' });

    fireEvent.click(screen.getByRole('button', { name: /log out/i }));

    await screen.findByText('null', { selector: '[data-testid="role"]' });
    expect(screen.getByTestId('is-admin')).toHaveTextContent('false');
  });

  it('populates role="admin" via the mount-time silent refresh path too, not just interactive login', async () => {
    setRefreshToken(ADMIN_REFRESH_TOKEN);
    renderProbe();

    await screen.findByText('admin', { selector: '[data-testid="role"]' });
    expect(screen.getByTestId('is-admin')).toHaveTextContent('true');
  });
});
