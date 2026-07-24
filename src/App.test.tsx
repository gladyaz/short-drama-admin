import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App', () => {
  it('mounts the app root (error boundary + QueryClient + Router) and renders the protected home route', () => {
    render(<App />);

    // Default location is "/", which resolves through the RequireAdmin wrapper
    // to the dashboard placeholder — proving the provider/router tree mounts.
    expect(
      screen.getByRole('heading', { name: /dashboard/i }),
    ).toBeInTheDocument();
  });
});
