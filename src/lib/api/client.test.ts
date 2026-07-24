import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import { apiFetch, setUnauthorizedHandler } from './client';
import { ApiError } from './errors';

/**
 * Unit tests for the refresh-on-401 mechanism in the API client layer,
 * exercised directly against `apiFetch`/`setUnauthorizedHandler` (rather
 * than through the full React `AuthProvider`), so the retry-exactly-once and
 * no-infinite-loop guarantees are verified at the layer that implements them.
 */

const PROTECTED_PATH = '/test/protected';

function unauthorizedBody() {
  return {
    statusCode: 401,
    code: 'INVALID_ACCESS_TOKEN',
    message: 'Invalid or expired access token',
  };
}

afterEach(() => {
  // This module-level handler is not reset by the global vitest setup (which
  // only clears tokens), so each test must clean up after itself.
  setUnauthorizedHandler(null);
});

describe('apiFetch refresh-on-401', () => {
  it('retries the original request exactly once after a successful refresh, and returns its result', async () => {
    server.use(
      http.get(
        `*${PROTECTED_PATH}`,
        () => HttpResponse.json(unauthorizedBody(), { status: 401 }),
        { once: true },
      ),
      http.get(`*${PROTECTED_PATH}`, () =>
        HttpResponse.json({ ok: true }, { status: 200 }),
      ),
    );

    const unauthorizedHandler = vi.fn().mockResolvedValue(true);
    setUnauthorizedHandler(unauthorizedHandler);

    const result = await apiFetch<{ ok: boolean }>(PROTECTED_PATH);

    expect(result).toEqual({ ok: true });
    expect(unauthorizedHandler).toHaveBeenCalledTimes(1);
  });

  it('surfaces the original 401 without looping when the refresh attempt fails', async () => {
    server.use(
      http.get(`*${PROTECTED_PATH}`, () =>
        HttpResponse.json(unauthorizedBody(), { status: 401 }),
      ),
    );

    const unauthorizedHandler = vi.fn().mockResolvedValue(false);
    setUnauthorizedHandler(unauthorizedHandler);

    await expect(apiFetch(PROTECTED_PATH)).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_ACCESS_TOKEN',
    });
    expect(unauthorizedHandler).toHaveBeenCalledTimes(1);
  });

  it('does not loop even if the retried request also comes back 401 (retry is attempted only once)', async () => {
    server.use(
      http.get(`*${PROTECTED_PATH}`, () =>
        HttpResponse.json(unauthorizedBody(), { status: 401 }),
      ),
    );

    const unauthorizedHandler = vi.fn().mockResolvedValue(true);
    setUnauthorizedHandler(unauthorizedHandler);

    await expect(apiFetch(PROTECTED_PATH)).rejects.toBeInstanceOf(ApiError);
    // The retried request (`skipAuthRetry: true`) must not trigger a second
    // refresh attempt even though it also failed with 401.
    expect(unauthorizedHandler).toHaveBeenCalledTimes(1);
  });

  it('never calls the unauthorized handler for a request marked skipAuthRetry (used by the auth endpoints themselves)', async () => {
    server.use(
      http.get(`*${PROTECTED_PATH}`, () =>
        HttpResponse.json(unauthorizedBody(), { status: 401 }),
      ),
    );

    const unauthorizedHandler = vi.fn().mockResolvedValue(true);
    setUnauthorizedHandler(unauthorizedHandler);

    await expect(
      apiFetch(PROTECTED_PATH, { skipAuthRetry: true }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(unauthorizedHandler).not.toHaveBeenCalled();
  });
});
