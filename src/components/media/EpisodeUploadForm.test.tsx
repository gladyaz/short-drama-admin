import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EpisodeUploadForm } from './EpisodeUploadForm';

/**
 * The new-episode upload form is CONTRACT-ONLY for this work unit (11C-A5):
 * file selection, the real `POST /admin/media` draft-create call, and the
 * mock upload adapter all land in 11C-A6. These tests assert the badge is
 * visibly present, the file-selection area is clearly a placeholder, and no
 * interaction — including a direct, programmatic form submission bypassing
 * the disabled submit button — can ever fabricate success or issue a real
 * network request.
 */
describe('EpisodeUploadForm (contract-only for 11C-A5)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders a badge explaining the upload lands in 11C-A6, and a file-selection placeholder', () => {
    render(<EpisodeUploadForm onClose={() => {}} />);

    expect(screen.getByText(/upload lands in 11c-a6/i)).toBeInTheDocument();
    expect(
      screen.getByText(/file selection coming in 11c-a6/i),
    ).toBeInTheDocument();
    // No real <input type="file"> is rendered — nothing here can select a
    // real file to (fabricate) upload.
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it('disables the submit button so a normal click cannot submit the form', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<EpisodeUploadForm onClose={() => {}} />);

    const submitButton = screen.getByRole('button', {
      name: /create draft/i,
    });
    expect(submitButton).toBeDisabled();

    fireEvent.click(submitButton);

    expect(screen.queryByText(/not available yet/i)).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('never fabricates success and never issues a network request even if the form is submitted directly (bypassing the disabled button)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<EpisodeUploadForm onClose={() => {}} />);

    fireEvent.change(screen.getByLabelText(/^title$/i), {
      target: { value: 'A New Episode' },
    });

    const submitButton = screen.getByRole('button', {
      name: /create draft/i,
    });
    const form = submitButton.closest('form');
    expect(form).not.toBeNull();

    fireEvent.submit(form as HTMLFormElement);

    expect(
      await screen.findByText(/not available yet.*11c-a6/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/success/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/draft created/i)).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('invokes onClose when Cancel is clicked', () => {
    const onClose = vi.fn();
    render(<EpisodeUploadForm onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
