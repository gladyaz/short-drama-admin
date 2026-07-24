import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageLoading } from './PageLoading';

describe('PageLoading', () => {
  it('renders an accessible, inline (non-full-viewport) loading status with a default label', () => {
    render(<PageLoading />);

    const status = screen.getByRole('status', { name: /loading/i });
    expect(status).toBeInTheDocument();
    // Page-level convention: inline within the shell's content area, not a
    // full-viewport takeover (that remains `Spinner`'s default behavior,
    // used pre-shell for the initial session check).
    expect(status.className).not.toMatch(/min-h-screen/);
  });

  it('renders a custom label for the specific loading state', () => {
    render(<PageLoading label="Loading series" />);

    expect(
      screen.getByRole('status', { name: /loading series/i }),
    ).toBeInTheDocument();
  });
});
