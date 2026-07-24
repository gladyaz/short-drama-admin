import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PageError } from './PageError';

describe('PageError', () => {
  it('renders an accessible, inline (non-full-viewport) error alert with default copy and no retry button when onRetry is omitted', () => {
    render(<PageError />);

    const alert = screen.getByRole('alert');
    expect(alert).toBeInTheDocument();
    expect(alert.className).not.toMatch(/min-h-screen/);
    expect(
      screen.getByRole('heading', { name: /something went wrong/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /retry/i }),
    ).not.toBeInTheDocument();
  });

  it('renders custom title/detail and invokes onRetry when the retry button is clicked', () => {
    const onRetry = vi.fn();
    render(
      <PageError
        title="Could not load series"
        detail="The request failed."
        onRetry={onRetry}
      />,
    );

    expect(
      screen.getByRole('heading', { name: /could not load series/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/the request failed/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
