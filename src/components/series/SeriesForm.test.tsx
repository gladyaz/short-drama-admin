import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SeriesForm } from './SeriesForm';

/**
 * The Series create/edit form is CONTRACT-ONLY (11C-A4): the backend has no
 * series-CRUD endpoint. These tests assert the badge is visibly present and
 * that no interaction — including a direct, programmatic form submission
 * that bypasses the disabled submit button — can ever produce a fake
 * success or issue a real network request.
 */
describe('SeriesForm (contract-only)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders a "pending backend endpoint" badge explaining why the form cannot be submitted', () => {
    render(<SeriesForm mode="create" onClose={() => {}} />);

    expect(screen.getByText(/pending backend endpoint/i)).toBeInTheDocument();
    // Both the badge and the disabled submit button carry the same
    // explanatory tooltip (belt-and-braces — badge for visibility, button
    // title for the exact disabled control an operator would try to click).
    expect(
      screen.getAllByTitle(/series management has no backend endpoint yet/i),
    ).toHaveLength(2);
  });

  it('disables the submit button so a normal click cannot submit the form', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<SeriesForm mode="create" onClose={() => {}} />);

    const submitButton = screen.getByRole('button', {
      name: /create series/i,
    });
    expect(submitButton).toBeDisabled();

    fireEvent.click(submitButton);

    expect(screen.queryByText(/not available yet/i)).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('never fabricates success and never issues a network request even if the form is submitted directly (bypassing the disabled button)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<SeriesForm mode="create" onClose={() => {}} />);

    fireEvent.change(screen.getByLabelText(/title/i), {
      target: { value: 'A Test Series' },
    });

    const submitButton = screen.getByRole('button', {
      name: /create series/i,
    });
    const form = submitButton.closest('form');
    expect(form).not.toBeNull();

    // Dispatch a real submit event directly on the form element, bypassing
    // the browser's normal "disabled submit button blocks submission"
    // behavior, to prove the handler itself is safe (defense in depth).
    fireEvent.submit(form as HTMLFormElement);

    expect(
      await screen.findByText(/not available yet.*no backend endpoint/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/success/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/created/i)).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('pre-fills edit mode from the given series and still never fabricates success on a direct submit', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(
      <SeriesForm
        mode="edit"
        series={{
          id: 'series-alpha',
          title: 'Alpha Beginnings',
          category: 'Romance',
          channelName: 'Channel A',
          episodeCount: 3,
        }}
        onClose={() => {}}
      />,
    );

    expect(screen.getByLabelText(/title/i)).toHaveValue('Alpha Beginnings');
    const submitButton = screen.getByRole('button', {
      name: /save changes/i,
    });
    expect(submitButton).toBeDisabled();

    const form = submitButton.closest('form');
    fireEvent.submit(form as HTMLFormElement);

    expect(
      await screen.findByText(/not available yet.*no backend endpoint/i),
    ).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('invokes onClose when Cancel is clicked', () => {
    const onClose = vi.fn();
    render(<SeriesForm mode="create" onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
