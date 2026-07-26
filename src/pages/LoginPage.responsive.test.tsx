import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../App';

/**
 * Responsive hardening (11C-R3): `LoginPage` was already a single column —
 * this only verifies the `Button` primitive and comfortable (>= 44px) input
 * touch heights. Kept separate from `App.auth-flow.test.tsx` so that suite
 * stays byte-for-byte unedited.
 */
describe('LoginPage responsive hardening (11C-R3)', () => {
  it('the Sign in button uses the shared Button primitive (>= 44px touch target)', async () => {
    render(<App />);

    expect(
      (await screen.findByRole('button', { name: /sign in/i })).className,
    ).toContain('min-h-11');
  });

  it('email/password inputs use a >= 44px comfortable touch height', async () => {
    render(<App />);

    expect((await screen.findByLabelText(/email/i)).className).toContain(
      'min-h-11',
    );
    expect(screen.getByLabelText(/password/i).className).toContain(
      'min-h-11',
    );
  });
});
