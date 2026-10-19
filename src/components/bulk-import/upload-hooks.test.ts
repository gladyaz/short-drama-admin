import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api/errors';
import type {
  ImportBatchProgressDto,
  ImportEpisodeItemDto,
} from '../../lib/api/import-batches';
import { FAKE_BATCH, FakeIngestion } from '../../test/fake-ingestion';
import { useBatchProgress } from './useBatchProgress';
import { useUploadBatchData } from './useUploadBatchData';

const loader = vi.hoisted(() => ({
  loadEpisodeWindow: vi.fn(),
  loadBatchForUpload: vi.fn(),
}));
vi.mock('../../lib/bulk-import/upload-loader', () => loader);

function progressOf(processing: number, complete: boolean) {
  return {
    batch: FAKE_BATCH,
    summary: {
      totalSeries: 1,
      totalEpisodes: 1,
      invalid: 0,
      skippedExists: 0,
      notPrepared: 0,
      awaitingUpload: 0,
      processing,
      ready: complete ? 1 : 0,
      failed: 0,
    },
    ingestionComplete: complete,
  } satisfies ImportBatchProgressDto;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

describe('useBatchProgress', () => {
  it('stops polling after a final 401 and shows the session error', async () => {
    const fetchProgress = vi.fn(async () => {
      throw new ApiError(401, 'UNAUTHORIZED', 'signed out');
    });

    const { result } = renderHook(() =>
      useBatchProgress('batch-1', {
        active: true,
        activeIntervalMs: 5,
        idleIntervalMs: 5,
        fetchProgress,
      }),
    );

    await waitFor(() => expect(result.current.error).not.toBeNull());
    await settle();
    expect(result.current.error?.code).toBe('SESSION_EXPIRED');
    expect(fetchProgress).toHaveBeenCalledTimes(1);
  });

  it('keeps polling through a transient failure, then clears the error', async () => {
    let calls = 0;
    const fetchProgress = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('Failed to fetch');
      return progressOf(1, false);
    });

    const { result } = renderHook(() =>
      useBatchProgress('batch-1', {
        active: false,
        activeIntervalMs: 5,
        idleIntervalMs: 5,
        fetchProgress,
      }),
    );

    await waitFor(() => expect(result.current.progress).not.toBeNull());
    expect(result.current.error).toBeNull();
  });

  it('stops polling once ingestion is complete and nothing is active', async () => {
    const fetchProgress = vi.fn(async () => progressOf(0, true));

    renderHook(() =>
      useBatchProgress('batch-1', {
        active: false,
        activeIntervalMs: 5,
        idleIntervalMs: 5,
        fetchProgress,
      }),
    );

    await waitFor(() => expect(fetchProgress).toHaveBeenCalled());
    await settle();
    expect(fetchProgress).toHaveBeenCalledTimes(1);
  });
});

describe('useUploadBatchData', () => {
  afterEach(() => {
    loader.loadEpisodeWindow.mockReset();
    loader.loadBatchForUpload.mockReset();
  });

  it('a failed re-read keeps the loaded batch (and its workspace) and reports the error', async () => {
    const fake = new FakeIngestion([{ rowRef: 0, sizeBytes: 10 }]);
    const base = fake.item(0) as ImportEpisodeItemDto;
    const initial = {
      batch: FAKE_BATCH,
      seriesItems: [],
      episodeItems: [base],
    };
    loader.loadBatchForUpload.mockRejectedValue(
      new TypeError('Failed to fetch'),
    );

    const { result } = renderHook(() => useUploadBatchData('batch-1', initial));
    act(() => result.current.reload());

    await waitFor(() => expect(result.current.reloadError).not.toBeNull());
    expect(result.current.reloadError?.code).toBe('NETWORK_ERROR');
    expect(result.current.state.status).toBe('ready');
  });

  it('a stale window refresh arriving after a newer one never overwrites it', async () => {
    const fake = new FakeIngestion([
      { rowRef: 0, sizeBytes: 10, state: 'processing' },
    ]);
    const base = fake.item(0) as ImportEpisodeItemDto;
    const initial = {
      batch: FAKE_BATCH,
      seriesItems: [],
      episodeItems: [base],
    };
    const resolvers: Array<(items: ImportEpisodeItemDto[]) => void> = [];
    loader.loadEpisodeWindow.mockImplementation(
      () =>
        new Promise<ImportEpisodeItemDto[]>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const now = vi.spyOn(Date, 'now');

    const { result } = renderHook(() => useUploadBatchData('batch-1', initial));
    // The older read (issued first) still saw `failed`; the newer one sees
    // `ready`. The older answer arrives last.
    now.mockReturnValue(Number.MAX_SAFE_INTEGER - 2);
    act(() => result.current.refreshWindow(0, 0));
    now.mockReturnValue(Number.MAX_SAFE_INTEGER - 1);
    act(() => result.current.refreshWindow(0, 0));

    const [older, newer] = resolvers;
    expect(older && newer).toBeDefined();
    await act(async () => newer?.([{ ...base, ingestionState: 'ready' }]));
    await act(async () => older?.([{ ...base, ingestionState: 'failed' }]));

    const state = result.current.state;
    expect(state.status).toBe('ready');
    if (state.status === 'ready') {
      expect(state.data.rows.get(0)?.ingestionState).toBe('ready');
    }
  });
});
