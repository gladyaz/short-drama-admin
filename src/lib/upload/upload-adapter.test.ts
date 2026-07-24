import { describe, expect, it, vi } from 'vitest';
import {
  MockUploadAdapter,
  MockUploadFailedError,
  UploadCancelledError,
  type UploadProgressEvent,
} from './upload-adapter';

/**
 * `MockUploadAdapter` is the byte-transfer stage of the 11C-A6 upload flow.
 * These tests drive it directly (fast `stepDelayMs`, small `steps`) so
 * progress/cancel/retry behavior is deterministic and does not depend on
 * real network timing — and, critically, confirm it never touches `fetch`
 * or any real network primitive.
 */

function makeFile(sizeBytes: number, name = 'episode.mp4'): File {
  return new File([new Uint8Array(sizeBytes)], name, { type: 'video/mp4' });
}

describe('MockUploadAdapter', () => {
  it('advances progress deterministically from 0% to 100% and resolves', async () => {
    const adapter = new MockUploadAdapter({ steps: 4, stepDelayMs: 1 });
    const file = makeFile(4000);
    const events: UploadProgressEvent[] = [];

    await adapter.upload({
      url: 'https://mock-presigned.example.test/put/1',
      file,
      onProgress: (event) => events.push(event),
    });

    expect(events.map((event) => event.percent)).toEqual([25, 50, 75, 100]);
    expect(events.at(-1)?.loadedBytes).toBe(4000);
    expect(events.at(-1)?.totalBytes).toBe(4000);
  });

  it('never calls fetch and never transfers real bytes over the network', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const adapter = new MockUploadAdapter({ steps: 2, stepDelayMs: 1 });
    const file = makeFile(2048);

    await adapter.upload({
      url: 'https://mock-presigned.example.test/put/1',
      file,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects immediately with UploadCancelledError when the signal is already aborted, emitting no progress', async () => {
    const adapter = new MockUploadAdapter({ steps: 4, stepDelayMs: 50 });
    const controller = new AbortController();
    controller.abort();
    const file = makeFile(1000);
    const events: number[] = [];

    await expect(
      adapter.upload({
        url: 'https://mock-presigned.example.test/put/1',
        file,
        signal: controller.signal,
        onProgress: (event) => events.push(event.percent),
      }),
    ).rejects.toBeInstanceOf(UploadCancelledError);
    expect(events).toHaveLength(0);
  });

  it('cancelling mid-upload reaches a cancelled state with no completion', async () => {
    const adapter = new MockUploadAdapter({ steps: 5, stepDelayMs: 10 });
    const controller = new AbortController();
    const file = makeFile(1000);
    const progressEvents: number[] = [];

    const uploadPromise = adapter.upload({
      url: 'https://mock-presigned.example.test/put/1',
      file,
      signal: controller.signal,
      onProgress: (event) => {
        progressEvents.push(event.percent);
        // Cancel as soon as the first tick lands, proving the abort happens
        // genuinely mid-transfer (some progress observed) rather than before
        // it ever started.
        if (progressEvents.length === 1) {
          controller.abort();
        }
      },
    });

    await expect(uploadPromise).rejects.toBeInstanceOf(UploadCancelledError);
    expect(progressEvents.length).toBeGreaterThan(0);
    expect(progressEvents).not.toContain(100);
  });

  it('simulateFailureOnce makes the next upload fail partway (no completion), and a later call can succeed (retry)', async () => {
    const adapter = new MockUploadAdapter({ steps: 4, stepDelayMs: 1 });
    adapter.simulateFailureOnce();
    const file = makeFile(1000);

    const firstAttemptProgress: number[] = [];
    await expect(
      adapter.upload({
        url: 'https://mock-presigned.example.test/put/1',
        file,
        onProgress: (event) => firstAttemptProgress.push(event.percent),
      }),
    ).rejects.toBeInstanceOf(MockUploadFailedError);
    expect(firstAttemptProgress).not.toContain(100);

    const retryProgress: number[] = [];
    await adapter.upload({
      url: 'https://mock-presigned.example.test/put/1',
      file,
      onProgress: (event) => retryProgress.push(event.percent),
    });
    expect(retryProgress.at(-1)).toBe(100);
  });

  it('simulateFailureOnce only affects the single next call, not every subsequent one', async () => {
    const adapter = new MockUploadAdapter({ steps: 2, stepDelayMs: 1 });
    const file = makeFile(500);

    adapter.simulateFailureOnce();
    await expect(
      adapter.upload({
        url: 'https://mock-presigned.example.test/put/1',
        file,
      }),
    ).rejects.toBeInstanceOf(MockUploadFailedError);

    // Two calls in a row after the one forced failure — neither should fail.
    await expect(
      adapter.upload({
        url: 'https://mock-presigned.example.test/put/1',
        file,
      }),
    ).resolves.toBeUndefined();
    await expect(
      adapter.upload({
        url: 'https://mock-presigned.example.test/put/1',
        file,
      }),
    ).resolves.toBeUndefined();
  });
});
