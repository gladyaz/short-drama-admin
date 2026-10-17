import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import { chunkRows, MAX_CHUNK_BYTES } from './registration-rows';
import {
  createTokenBucket,
  isTransientError,
  runWithConcurrency,
  withRetry,
} from './request-pacing';

describe('createTokenBucket', () => {
  it('allows a burst, then paces to the refill rate', async () => {
    let now = 0;
    const waits: number[] = [];
    const bucket = createTokenBucket({
      capacity: 2,
      refillPerSecond: 2,
      now: () => now,
      wait: async (ms) => {
        waits.push(ms);
        now += ms;
      },
    });

    await bucket.acquire();
    await bucket.acquire();
    await bucket.acquire();

    expect(waits).toEqual([500]);
  });
});

describe('isTransientError', () => {
  it.each([
    ['network failure', new TypeError('Failed to fetch'), true],
    ['429', new ApiError(429, 'HTTP_ERROR', 'slow down'), true],
    ['503', new ApiError(503, 'HTTP_ERROR', 'unavailable'), true],
    ['400', new ApiError(400, 'VALIDATION_FAILED', 'bad'), false],
    ['401', new ApiError(401, 'INVALID_ACCESS_TOKEN', 'expired'), false],
    ['409', new ApiError(409, 'IMPORT_ROW_CONFLICT', 'conflict'), false],
    ['abort', new DOMException('aborted', 'AbortError'), false],
  ])('%s → %s', (_label, error, expected) => {
    expect(isTransientError(error)).toBe(expected);
  });
});

describe('withRetry', () => {
  it('retries transient failures with the configured delays, then gives up', async () => {
    const waits: number[] = [];
    let attempts = 0;

    await expect(
      withRetry(
        async () => {
          attempts += 1;
          throw new TypeError('Failed to fetch');
        },
        {
          delaysMs: [10, 20],
          wait: async (ms) => {
            waits.push(ms);
          },
        },
      ),
    ).rejects.toThrow(TypeError);
    expect(attempts).toBe(3);
    expect(waits).toEqual([10, 20]);
  });

  it('does not retry a definitive 4xx answer', async () => {
    let attempts = 0;

    await expect(
      withRetry(async () => {
        attempts += 1;
        throw new ApiError(409, 'IMPORT_ROW_CONFLICT', 'conflict');
      }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(attempts).toBe(1);
  });
});

describe('runWithConcurrency', () => {
  it('never runs more than the limit at once and runs every task', async () => {
    let running = 0;
    let peak = 0;
    let done = 0;
    const tasks = Array.from({ length: 20 }, () => async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      done += 1;
    });

    await runWithConcurrency(tasks, 3);

    expect(peak).toBe(3);
    expect(done).toBe(20);
  });

  it('starts no new task after a failure and rethrows the first error', async () => {
    let started = 0;
    const tasks = Array.from({ length: 10 }, (_, index) => async () => {
      started += 1;
      if (index === 0) throw new Error('boom');
      await new Promise((resolve) => setTimeout(resolve, 1));
    });

    await expect(runWithConcurrency(tasks, 2)).rejects.toThrow('boom');
    expect(started).toBeLessThan(10);
  });
});

describe('chunkRows', () => {
  it('caps chunks at 100 rows', () => {
    const rows = Array.from({ length: 250 }, (_, rowRef) => ({ rowRef }));

    expect(chunkRows(rows).map((chunk) => chunk.length)).toEqual([
      100, 100, 50,
    ]);
  });

  it('also caps chunks by serialized size (multi-byte captions)', () => {
    const caption = '爱'.repeat(2000); // ~6 KB of UTF-8 per row
    const rows = Array.from({ length: 100 }, (_, rowRef) => ({
      rowRef,
      caption,
    }));
    const encoder = new TextEncoder();

    const chunks = chunkRows(rows);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toHaveLength(100);
    for (const chunk of chunks) {
      expect(
        encoder.encode(JSON.stringify({ rows: chunk })).length,
      ).toBeLessThanOrEqual(MAX_CHUNK_BYTES + 32);
    }
  });
});
