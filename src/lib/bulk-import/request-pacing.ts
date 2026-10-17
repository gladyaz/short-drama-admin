import { ApiError } from '../api/errors';

/**
 * Request pacing for bulk-import metadata calls.
 *
 * The backend applies one app-wide throttle of 300 requests per 60 s per IP
 * (`ThrottlerGuard`, `src/common/rate-limit.constants.ts`) to every
 * registration and items request, shared with everything else the operator's
 * network does. A 20,000-episode manifest needs ~200 registration chunks
 * plus ~100 item pages, so the client paces itself well below that limit
 * (a token bucket: short bursts, then ~120/min sustained) and keeps only a
 * few chunks in flight (the server serializes chunks of one batch anyway).
 */

export const REGISTRATION_CONCURRENCY = 3;
export const PACING_BURST = 30;
export const PACING_REFILL_PER_SECOND = 2;
/** Delays before the 1st and 2nd automatic retry of a transient failure. */
export const RETRY_DELAYS_MS: readonly number[] = [1000, 3000];

export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export const sleep: Sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

export interface RateLimiter {
  /** Resolves when one more request may start. */
  acquire(signal?: AbortSignal): Promise<void>;
}

export interface TokenBucketOptions {
  capacity: number;
  refillPerSecond: number;
  now?: () => number;
  wait?: Sleep;
}

/** A token bucket shared by every request of one registration run. */
export function createTokenBucket(options: TokenBucketOptions): RateLimiter {
  const now = options.now ?? (() => Date.now());
  const wait = options.wait ?? sleep;
  let tokens = options.capacity;
  let updatedAt = now();

  const refill = () => {
    const current = now();
    tokens = Math.min(
      options.capacity,
      tokens + ((current - updatedAt) / 1000) * options.refillPerSecond,
    );
    updatedAt = current;
  };

  return {
    async acquire(signal) {
      for (;;) {
        if (signal?.aborted) throw abortError();
        refill();
        if (tokens >= 1) {
          tokens -= 1;
          return;
        }
        const missing = 1 - tokens;
        await wait(
          Math.ceil((missing / options.refillPerSecond) * 1000),
          signal,
        );
      }
    },
  };
}

export function createDefaultRateLimiter(): RateLimiter {
  return createTokenBucket({
    capacity: PACING_BURST,
    refillPerSecond: PACING_REFILL_PER_SECOND,
  });
}

/** A limiter that never waits — for tests. */
export const UNLIMITED: RateLimiter = {
  async acquire(signal) {
    if (signal?.aborted) throw abortError();
  },
};

const TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504]);

/**
 * Worth retrying unchanged: a network failure (`fetch` rejects with a
 * `TypeError`), a throttle (429) or a server/gateway error. Every
 * registration request is idempotent (an identical resend is a no-op), so a
 * retry can never double-register a row. A 4xx is a real answer, not noise.
 */
export function isTransientError(error: unknown): boolean {
  if (isAbortError(error)) return false;
  if (error instanceof ApiError) return TRANSIENT_STATUSES.has(error.status);
  return error instanceof TypeError;
}

export interface RetryOptions {
  delaysMs?: readonly number[];
  wait?: Sleep;
  signal?: AbortSignal;
}

export async function withRetry<T>(
  attempt: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const delays = options.delaysMs ?? RETRY_DELAYS_MS;
  const wait = options.wait ?? sleep;
  for (let retry = 0; ; retry += 1) {
    try {
      return await attempt();
    } catch (error) {
      const delay = delays[retry];
      if (delay === undefined || !isTransientError(error)) {
        throw error;
      }
      await wait(delay, options.signal);
    }
  }
}

/**
 * Runs `tasks` with at most `limit` in flight. On the first failure no new
 * task starts; in-flight tasks settle, then that first error is thrown.
 * Tasks may complete in any order.
 */
export async function runWithConcurrency(
  tasks: readonly (() => Promise<void>)[],
  limit: number,
  signal?: AbortSignal,
): Promise<void> {
  let next = 0;
  const failures: unknown[] = [];

  const worker = async () => {
    while (failures.length === 0 && next < tasks.length) {
      if (signal?.aborted) {
        failures.push(abortError());
        return;
      }
      const task = tasks[next];
      next += 1;
      try {
        await task?.();
      } catch (error) {
        failures.push(error);
      }
    }
  };

  const workers = Math.max(1, Math.min(limit, tasks.length));
  await Promise.all(Array.from({ length: workers }, worker));
  if (failures.length > 0) {
    throw failures[0];
  }
}
