import { fireEvent, render, screen, within } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import type { RegistrationOverrides } from '../components/bulk-import/useImportRegistration';
import { registerImportEpisodes } from '../lib/api/import-batches';
import {
  DEFAULT_IMPORT_BATCHES_API,
  type ImportBatchesApi,
} from '../lib/bulk-import/registration';
import { UNLIMITED } from '../lib/bulk-import/request-pacing';
import {
  browserFile,
  csvOf,
  episodeRow,
  type CsvRow,
} from '../test/bulk-import-fixtures';
import { ADMIN_EMAIL, ADMIN_PASSWORD } from '../test/handlers';
import {
  createFakeImportBackend,
  forbiddenRequests,
  outOfContractRequests,
  type FakeImportBackend,
} from '../test/import-batch-backend';
import { server } from '../test/server';
import BulkImportPage from './BulkImportPage';

/**
 * Bulk Import (UI-1) through the rendered page, against an in-memory fake of
 * the backend's import-batch API (`src/test/import-batch-backend.ts`). The
 * fake records every request so each flow can also prove that nothing
 * outside the validation stage — prepare-uploads, retry, progress,
 * complete-upload, any PUT — was ever called.
 */

const FAST: RegistrationOverrides = {
  limiter: UNLIMITED,
  wait: async () => {},
};

const ROWS: readonly CsvRow[] = [
  episodeRow({
    series_title: 'Cinta di Ujung Senja',
    episode_number: '1',
    video_filename: 'LOVE001_EP01.mp4',
  }),
  episodeRow({ episode_number: '2', video_filename: 'LOVE001_EP02.mp4' }),
];

const videos = () => [
  browserFile('LOVE001_EP01.mp4'),
  browserFile('LOVE001_EP02.mp4'),
];

let backend: FakeImportBackend;

beforeEach(() => {
  backend = createFakeImportBackend();
  server.use(...backend.handlers);
});

function renderPage(overrides: RegistrationOverrides = FAST) {
  return render(
    <MemoryRouter initialEntries={['/bulk-import']}>
      <BulkImportPage registrationOverrides={overrides} />
    </MemoryRouter>,
  );
}

async function selectCsv(rows: readonly CsvRow[]) {
  const file = new File([csvOf(rows)], 'import.csv', { type: 'text/csv' });
  fireEvent.change(screen.getByLabelText('Select CSV'), {
    target: { files: [file] },
  });
  await screen.findByText(/episode rows\./);
}

function selectVideos(files: File[]) {
  fireEvent.change(screen.getByLabelText('Select video files'), {
    target: { files },
  });
}

async function goToValidation(rows: readonly CsvRow[], files: File[]) {
  await selectCsv(rows);
  fireEvent.click(screen.getByRole('button', { name: 'Next: select media' }));
  selectVideos(files);
  fireEvent.click(screen.getByRole('button', { name: 'Next: validate' }));
  await screen.findByRole('heading', { name: '3. Validation' });
}

async function validateWithServer() {
  fireEvent.click(screen.getByRole('button', { name: 'Validate with server' }));
}

function statValue(groupLabel: string, statLabel: string): string {
  const group = screen.getByLabelText(groupLabel);
  return (
    within(group).getByText(statLabel).nextElementSibling?.textContent ?? ''
  );
}

describe('BulkImportPage', () => {
  it('offers the CSV template download', () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    renderPage();

    fireEvent.click(
      screen.getByRole('button', { name: 'Download CSV template' }),
    );

    expect(click).toHaveBeenCalledTimes(1);
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      'red-panda-bulk-import-template.csv',
    );
  });

  it('shows local errors and sends nothing to the server while they exist', async () => {
    renderPage();

    await goToValidation(
      [episodeRow({ category: 'Romance' })],
      [browserFile('LOVE001_EP01.mp4')],
    );

    expect(screen.getByText('Value not allowed.')).toBeInTheDocument();
    expect(screen.getByText('(must fix)')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Validate with server' }),
    ).toBeDisabled();
    expect(backend.requests).toEqual([]);
  });

  it('summarises file matching on the media step', async () => {
    renderPage();
    await selectCsv(ROWS);
    fireEvent.click(screen.getByRole('button', { name: 'Next: select media' }));

    selectVideos([
      browserFile('LOVE001_EP01.mp4'),
      browserFile('poster.jpg'),
      browserFile('extra.mp4'),
    ]);

    expect(statValue('File matching', 'Matched')).toBe('1');
    expect(statValue('File matching', 'Missing')).toBe('1');
    expect(statValue('File matching', 'Not in CSV')).toBe('1');
    expect(screen.getByText(/1 image or hidden file/)).toBeInTheDocument();
  });

  it('validates with the server, shows its classification, filters, and reaches the Ready gate', async () => {
    backend = createFakeImportBackend({
      existingSeries: new Map([['LOVE001', { title: 'Old title' }]]),
    });
    server.use(...backend.handlers);
    renderPage();
    await goToValidation(ROWS, videos());

    await validateWithServer();

    expect(await screen.findByText(/New batch created \(/)).toBeInTheDocument();
    expect(
      screen.getByText('Existing series has a different title.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Existing series')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Warnings \(1\)/ }));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(2); // header + 1

    fireEvent.click(
      screen.getByRole('button', { name: 'Next: review readiness' }),
    );
    expect(await screen.findByText('Ready for upload')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Continue to upload' }),
    ).toBeEnabled();
    // Opening the upload step prepares nothing until "Start upload".
    expect(
      backend.requests.filter((request) =>
        /prepare-uploads|\/retry$|complete-upload/.test(request.path),
      ),
    ).toEqual([]);
    expect(outOfContractRequests(backend.requests)).toEqual([]);
  });

  it('is not ready for upload when the server finds invalid rows', async () => {
    renderPage();
    // Episode 2's file is not selected → the server marks it invalid.
    await goToValidation(ROWS, [browserFile('LOVE001_EP01.mp4')]);

    await validateWithServer();
    await screen.findByText(/New batch created \(/);
    fireEvent.click(
      screen.getByRole('button', { name: 'Next: review readiness' }),
    );

    expect(
      await screen.findByText('Not ready for upload — fix the invalid rows'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/0 invalid series and 1 invalid episodes/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Continue to upload' }),
    ).not.toBeInTheDocument();
  });

  it('announces registration progress while it runs', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const api: ImportBatchesApi = {
      ...DEFAULT_IMPORT_BATCHES_API,
      registerImportEpisodes: async (...args) => {
        await gate;
        return registerImportEpisodes(...args);
      },
    };
    renderPage({ ...FAST, api });
    await goToValidation(ROWS, videos());

    await validateWithServer();

    expect(
      await screen.findByText('Registering episodes: 0/1 chunks'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Validating…' })).toBeDisabled();
    release();
    expect(await screen.findByText(/New batch created \(/)).toBeInTheDocument();
  });

  it('recovers from a network failure with Retry validation, resuming the same batch', async () => {
    backend.setFailure((request) =>
      request.path.endsWith('/episodes') ? HttpResponse.error() : null,
    );
    renderPage();
    await goToValidation(ROWS, videos());

    await validateWithServer();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/network connection failed/i);
    expect(alert).toHaveTextContent('NETWORK_ERROR');

    backend.setFailure(null);
    fireEvent.click(screen.getByRole('button', { name: 'Retry validation' }));

    expect(
      await screen.findByText(/Existing batch resumed \(/),
    ).toBeInTheDocument();
    expect(backend.batches()).toHaveLength(1);
    expect(forbiddenRequests(backend.requests)).toEqual([]);
  });

  it('changing the selected files invalidates the server result', async () => {
    renderPage();
    await goToValidation(ROWS, videos());
    await validateWithServer();
    await screen.findByText(/New batch created \(/);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Clear selected files' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next: validate' }));

    expect(
      await screen.findByRole('button', { name: 'Validate with server' }),
    ).toBeEnabled();
    expect(screen.queryByText(/New batch created \(/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled();
  });

  it('moves focus to the new step heading on every step change', async () => {
    renderPage();
    await selectCsv(ROWS);

    fireEvent.click(screen.getByRole('button', { name: 'Next: select media' }));

    expect(screen.getByRole('heading', { name: '2. Media' })).toHaveFocus();
  });

  it('re-picking files that are already selected keeps the server result', async () => {
    // The same File handles (same name, size, mtime) — as a real re-pick.
    const selected = videos();
    renderPage();
    await goToValidation(ROWS, selected);
    await validateWithServer();
    await screen.findByText(/New batch created \(/);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    selectVideos(selected);
    fireEvent.click(screen.getByRole('button', { name: 'Next: validate' }));

    expect(await screen.findByText(/New batch created \(/)).toBeInTheDocument();
  });

  it('announces phases to assistive tech, not every chunk', async () => {
    renderPage();
    await goToValidation(ROWS, videos());

    await validateWithServer();
    await screen.findByText(/New batch created \(/);

    const live = screen
      .getAllByRole('status')
      .find((region) => region.className.includes('sr-only'));
    expect(live).toHaveTextContent(
      'Server validation complete. New batch created.',
    );
    expect(live).not.toHaveTextContent(/chunks/);
  });

  it('never reads video bytes — only the CSV is read', async () => {
    const readAsText = vi.spyOn(FileReader.prototype, 'readAsText');
    const readAsArrayBuffer = vi.spyOn(
      FileReader.prototype,
      'readAsArrayBuffer',
    );
    const readAsDataURL = vi.spyOn(FileReader.prototype, 'readAsDataURL');
    const slice = vi.spyOn(Blob.prototype, 'slice');
    renderPage();

    await goToValidation(ROWS, videos());
    await validateWithServer();
    await screen.findByText(/New batch created \(/);

    expect(readAsText).toHaveBeenCalledTimes(1);
    expect((readAsText.mock.calls[0]?.[0] as File).name).toBe('import.csv');
    expect(readAsArrayBuffer).not.toHaveBeenCalled();
    expect(readAsDataURL).not.toHaveBeenCalled();
    expect(slice).not.toHaveBeenCalled();
  });

  it('is reachable from the sidebar as "Bulk Import"', async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText(/email/i), {
      target: { value: ADMIN_EMAIL },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: ADMIN_PASSWORD },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await screen.findByRole('heading', { name: /dashboard/i });

    const nav = screen.getByRole('navigation', { name: /primary/i });
    fireEvent.click(within(nav).getByRole('link', { name: 'Bulk Import' }));

    expect(
      await screen.findByRole('heading', { name: 'Bulk Import', level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: 'Bulk import steps' }),
    ).toBeInTheDocument();
  });
});
