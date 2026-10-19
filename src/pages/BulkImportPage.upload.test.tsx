import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import type { UploadStepOverrides } from '../components/bulk-import/UploadStep';
import { UNLIMITED } from '../lib/bulk-import/request-pacing';
import {
  browserFile,
  csvOf,
  episodeRow,
  type CsvRow,
} from '../test/bulk-import-fixtures';
import {
  RecordingAdapter,
  type FakeIngestion,
  type RecordingAdapterOptions,
} from '../test/fake-ingestion';
import {
  createFakeImportBackend,
  outOfContractRequests,
  type FakeImportBackend,
  type FakeImportBackendOptions,
} from '../test/import-batch-backend';
import { server } from '../test/server';
import BulkImportPage from './BulkImportPage';

/**
 * Bulk Import UI-2 (upload stage) through the rendered page, against the
 * in-memory fake of the import-batch API (now including prepare-uploads,
 * retry, progress and the EXISTING complete-upload) and a recording upload
 * transport. Every flow also proves the page stayed inside the upload
 * contract: no publish, no poster/cover, no other media route.
 */

const ROWS: readonly CsvRow[] = [
  episodeRow({
    series_title: 'Cinta di Ujung Senja',
    episode_number: '1',
    video_filename: 'LOVE001_EP01.mp4',
  }),
  episodeRow({ episode_number: '2', video_filename: 'LOVE001_EP02.mp4' }),
];

let backend: FakeImportBackend;

function useBackend(options: FakeImportBackendOptions = {}) {
  backend = createFakeImportBackend(options);
  server.use(...backend.handlers);
}

beforeEach(() => useBackend());

/** A transport whose successful PUTs land in the fake backend's storage. */
function adapterFor(options: RecordingAdapterOptions = {}): RecordingAdapter {
  const storage = {
    add: (mediaId: string) => {
      for (const batch of backend.batches()) {
        batch.ingestion?.storage.add(mediaId);
      }
    },
  };
  return new RecordingAdapter({ storage } as unknown as FakeIngestion, options);
}

function overrides(adapter?: RecordingAdapter): UploadStepOverrides {
  return {
    session: {
      ...(adapter ? { adapter } : {}),
      limiter: UNLIMITED,
      wait: async () => {},
      snapshotThrottleMs: 10,
    },
    loader: { limiter: UNLIMITED, wait: async () => {} },
    poll: { activeIntervalMs: 25, idleIntervalMs: 50 },
  };
}

function renderPage(
  adapter: RecordingAdapter | undefined,
  entry = '/bulk-import',
) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <BulkImportPage
        registrationOverrides={{ limiter: UNLIMITED, wait: async () => {} }}
        uploadOverrides={overrides(adapter)}
      />
    </MemoryRouter>,
  );
}

const videos = () => [
  browserFile('LOVE001_EP01.mp4'),
  browserFile('LOVE001_EP02.mp4'),
];

async function validateAndOpenUpload(files: File[]) {
  const csv = new File([csvOf(ROWS)], 'import.csv', { type: 'text/csv' });
  fireEvent.change(screen.getByLabelText('Select CSV'), {
    target: { files: [csv] },
  });
  await screen.findByText(/episode rows\./);
  fireEvent.click(screen.getByRole('button', { name: 'Next: select media' }));
  fireEvent.change(screen.getByLabelText('Select video files'), {
    target: { files },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Next: validate' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Validate with server' }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Next: review readiness' }),
  );
  await screen.findByRole('heading', { name: '4. Upload' });
}

async function startUpload() {
  fireEvent.click(
    await screen.findByRole('button', { name: 'Continue to upload' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Start upload' }));
}

function calls(pattern: RegExp, method?: string) {
  return backend.requests.filter(
    (request) =>
      pattern.test(request.path) && (!method || request.method === method),
  );
}

function ingestion(): FakeIngestion {
  return backend.ingestionOf('batch-1');
}

function planValue(label: string): string {
  const plan = screen.getByLabelText('Upload plan');
  return within(plan).getByText(label).nextElementSibling?.textContent ?? '';
}

describe('Bulk import — upload stage', () => {
  it('runs end to end: Ready → confirm → prepare → PUT → complete-upload → processing → ready → complete', async () => {
    const adapter = adapterFor();
    renderPage(adapter);
    await validateAndOpenUpload(videos());

    expect(await screen.findByText('Ready for upload')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to upload' }));
    expect(planValue('Episodes to upload')).toBe('2');
    expect(planValue('Files selected for them')).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: 'Start upload' }));

    expect(
      await screen.findByText('Uploads complete — processing videos'),
    ).toBeInTheDocument();
    expect(adapter.puts.map((put) => put.fileName).sort()).toEqual([
      'LOVE001_EP01.mp4',
      'LOVE001_EP02.mp4',
    ]);
    expect(adapter.puts.every((put) => put.contentType === 'video/mp4')).toBe(
      true,
    );

    ingestion().settle('ready');
    expect(await screen.findByText('Bulk import complete')).toBeInTheDocument();
    expect(
      screen.getByText(/2 ready \(processing complete\)/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Nothing has been published/)).toBeInTheDocument();

    // Endpoint audit for normal new uploads.
    expect(calls(/\/prepare-uploads$/, 'POST').length).toBeGreaterThan(0);
    expect(calls(/\/complete-upload$/, 'POST')).toHaveLength(2);
    expect(calls(/\/progress$/, 'GET').length).toBeGreaterThan(0);
    expect(calls(/\/retry$/, 'POST')).toEqual([]);
    expect(ingestion().draftsCreated).toBe(2);
    expect(outOfContractRequests(backend.requests)).toEqual([]);
  });

  it('A: an interrupted upload is retried with a fresh URL for the SAME draft', async () => {
    const adapter = adapterFor({ failNext: new Map([['media-2', 500]]) });
    renderPage(adapter);
    await validateAndOpenUpload(videos());
    await startUpload();

    expect(
      await screen.findByText(/1 episode\(s\) need attention/),
    ).toBeInTheDocument();
    expect(screen.getByText('UPLOAD_FAILED')).toBeInTheDocument();
    expect(calls(/media-2\/complete-upload$/)).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: /^Retry failed/ }));

    expect(
      await screen.findByText('Uploads complete — processing videos'),
    ).toBeInTheDocument();
    const retried = adapter.puts.filter((put) => put.mediaId === 'media-2');
    expect(retried).toHaveLength(2);
    expect(retried[0]?.url).not.toBe(retried[1]?.url);
    expect(calls(/\/retry$/, 'POST')).toHaveLength(1);
    expect(ingestion().draftsCreated).toBe(2);
    expect(outOfContractRequests(backend.requests)).toEqual([]);
  });

  it('C: a skipped existing episode needs no file, no PUT and no complete-upload', async () => {
    useBackend({
      existingEpisodes: new Map([
        [JSON.stringify(['LOVE001', 2]), 'Episode 1'],
      ]),
    });
    const adapter = adapterFor();
    renderPage(adapter);
    await validateAndOpenUpload([browserFile('LOVE001_EP01.mp4')]);
    await startUpload();

    await screen.findByText('Uploads complete — processing videos');
    expect(adapter.puts.map((put) => put.fileName)).toEqual([
      'LOVE001_EP01.mp4',
    ]);
    expect(calls(/\/complete-upload$/)).toHaveLength(1);
    expect(ingestion().draftsCreated).toBe(1);
  });

  it('D: a failed transcode is retried (transcode_retried) with no PUT or complete-upload', async () => {
    const adapter = adapterFor();
    renderPage(adapter);
    await validateAndOpenUpload(videos());
    await startUpload();
    await screen.findByText('Uploads complete — processing videos');
    const putsBefore = adapter.puts.length;
    const completesBefore = calls(/\/complete-upload$/).length;

    ingestion().settle('failed', [0]);
    ingestion().settle('ready', [1]);
    expect(
      await screen.findByText(/1 episode\(s\) need attention/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Retry failed/ }));

    await waitFor(() =>
      expect(ingestion().rows.get(0)?.state).toBe('processing'),
    );
    ingestion().settle('ready');
    expect(await screen.findByText('Bulk import complete')).toBeInTheDocument();
    expect(adapter.puts).toHaveLength(putsBefore);
    expect(calls(/\/complete-upload$/)).toHaveLength(completesBefore);
    expect(ingestion().retryCalls).toEqual([[0]]);
  });

  it('E/F: after a reload the server state is rebuilt, files are absent, and only rows still needing upload ask for them', async () => {
    const adapter = adapterFor({ failNext: new Map([['media-2', 500]]) });
    const first = renderPage(adapter);
    await validateAndOpenUpload(videos());
    await startUpload();
    await screen.findByText(/1 episode\(s\) need attention/);
    first.unmount(); // the "reload": every File handle and local state is gone

    const later = adapterFor();
    renderPage(later, '/bulk-import?batch=batch-1');

    expect(
      await screen.findByText('File required — re-select media'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/1 episode\(s\) still need an upload/),
    ).toBeInTheDocument();
    // F: without the file nothing can start, and nothing is prepared.
    fireEvent.click(screen.getByRole('button', { name: 'Continue to upload' }));
    expect(screen.getByRole('button', { name: 'Start upload' })).toBeDisabled();
    const preparesBefore = calls(/\/prepare-uploads$/).length;
    const retriesBefore = calls(/\/retry$/).length;

    fireEvent.change(screen.getByLabelText('Re-select video files'), {
      target: { files: videos() },
    });
    expect(await screen.findByText(/Matched 1 file\(s\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start upload' }));

    await waitFor(() =>
      expect(later.puts.map((put) => put.mediaId)).toEqual(['media-2']),
    );
    await waitFor(() =>
      expect(ingestion().rows.get(1)?.state).toBe('processing'),
    );
    // The row already has a draft: it gets a fresh URL through retry and is
    // never prepared again.
    expect(calls(/\/retry$/).length).toBeGreaterThan(retriesBefore);
    expect(calls(/\/prepare-uploads$/)).toHaveLength(preparesBefore);
    // The reload never created a second draft for either row.
    expect(ingestion().draftsCreated).toBe(2);
    expect(outOfContractRequests(backend.requests)).toEqual([]);
  });

  it('B: a reloaded batch whose rows are all uploaded has nothing to upload', async () => {
    const adapter = adapterFor();
    const first = renderPage(adapter);
    await validateAndOpenUpload(videos());
    await startUpload();
    await screen.findByText('Uploads complete — processing videos');
    first.unmount();
    const putsBefore = adapter.puts.length;

    renderPage(adapterFor(), '/bulk-import?batch=batch-1');

    expect(await screen.findByText('Nothing to upload')).toBeInTheDocument();
    expect(
      screen.queryByText('File required — re-select media'),
    ).not.toBeInTheDocument();
    expect(adapter.puts).toHaveLength(putsBefore);
  });

  it('uses the real XHR adapter: bytes go straight to storage, never through the API', async () => {
    renderPage(undefined);
    await validateAndOpenUpload(videos());
    await startUpload();

    expect(
      await screen.findByText('Uploads complete — processing videos'),
    ).toBeInTheDocument();
    expect(calls(/^\/put\//, 'PUT')).toHaveLength(2);
    expect(calls(/^\/admin\//, 'PUT')).toEqual([]);
    expect(calls(/\/complete-upload$/)).toHaveLength(2);
  });

  it('announces state changes, not progress ticks', async () => {
    const adapter = adapterFor({ delayMs: 20 });
    renderPage(adapter);
    await validateAndOpenUpload(videos());
    await startUpload();

    await screen.findByText('Uploads complete — processing videos');
    const live = screen
      .getAllByRole('status')
      .find(
        (region) =>
          region.className.includes('sr-only') &&
          region.textContent?.startsWith('Uploads'),
      );
    expect(live).toHaveTextContent(
      'Uploads finished. Videos are processing on the server.',
    );
    expect(live?.textContent).not.toMatch(/%/);
  });

  it('moves focus with the confirmation, and a paused run keeps the manifest locked', async () => {
    const adapter = adapterFor({ delayMs: 200 });
    renderPage(adapter);
    await validateAndOpenUpload(videos());

    fireEvent.click(
      await screen.findByRole('button', { name: 'Continue to upload' }),
    );
    expect(document.activeElement).toHaveTextContent('Confirm upload');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Continue to upload' }),
    );

    await startUpload();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Pause uploads' }),
    );
    await screen.findByRole('button', { name: 'Resume uploads' });

    fireEvent.click(screen.getByRole('button', { name: 'Media' }));
    expect(screen.getByLabelText('Select video files')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Metadata' }));
    expect(screen.getByLabelText('Select CSV')).toBeDisabled();
  });

  it('pauses when the browser goes offline and resumes on request', async () => {
    const adapter = adapterFor({ delayMs: 200 });
    renderPage(adapter);
    await validateAndOpenUpload(videos());
    await startUpload();
    await screen.findByRole('button', { name: 'Pause uploads' });

    fireEvent(window, new Event('offline'));
    expect(await screen.findByText('Network interrupted')).toBeInTheDocument();
    fireEvent(window, new Event('online'));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Resume uploads' }),
    );

    expect(
      await screen.findByText(
        'Uploads complete — processing videos',
        {},
        { timeout: 4000 },
      ),
    ).toBeInTheDocument();
    expect(ingestion().draftsCreated).toBe(2);
    expect(calls(/\/complete-upload$/)).toHaveLength(2);
  });
});
