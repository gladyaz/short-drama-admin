import { ApiError, isApiErrorBody } from './errors';

/**
 * Base URL of the backend API. Injected at build time from `VITE_API_BASE_URL`
 * (see `.env.example`). Falls back to an empty string (same-origin) when unset.
 */
const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '';

const HTTP_NO_CONTENT = 204;

type AccessTokenProvider = () => string | null;

/**
 * A2 hook point. The auth layer (11C-A2) registers a provider that returns the
 * current in-memory access token; `apiFetch` attaches it as a `Bearer` header
 * on every request. The access token lives ONLY in memory and is NEVER logged
 * or persisted here. Left unset in A1, so requests go out unauthenticated.
 */
let accessTokenProvider: AccessTokenProvider | null = null;

export function setAccessTokenProvider(
  provider: AccessTokenProvider | null,
): void {
  accessTokenProvider = provider;
}

const HTTP_UNAUTHORIZED = 401;

/**
 * Attempts to refresh the session (via `POST /auth/refresh`) after a 401.
 * Resolves `true` if the refresh succeeded (the caller should retry the
 * original request once), `false` otherwise (the caller should surface the
 * original 401). Registered by the auth layer (`AuthProvider`); `null` when
 * no auth layer is wired (e.g. before A2, or in isolated unit tests).
 */
type UnauthorizedHandler = () => Promise<boolean>;

let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(
  handler: UnauthorizedHandler | null,
): void {
  unauthorizedHandler = handler;
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  /**
   * A JSON-serializable request body. When provided, it is stringified and the
   * `Content-Type: application/json` header is set automatically.
   */
  json?: unknown;
  /** Raw body, for the rare non-JSON case. Ignored when `json` is set. */
  body?: BodyInit | null;
  /**
   * Internal infinite-loop guard: set on retried requests and on the
   * auth-endpoint calls that implement the refresh mechanism itself
   * (`/auth/login`, `/auth/refresh`, `/auth/logout`) so a 401 from one of
   * those can never trigger another refresh attempt. Not intended for
   * feature-code callers.
   */
  skipAuthRetry?: boolean;
}

/**
 * The single typed fetch wrapper for the backend API.
 *
 * - Prefixes `API_BASE_URL`.
 * - Serializes a `json` body and sets JSON headers.
 * - Attaches the in-memory access token (A2) when a provider is registered.
 * - Parses JSON responses and throws a typed {@link ApiError} on any non-2xx,
 *   preserving the backend's `{ statusCode, code, message }` envelope.
 * - Refresh-on-401 (A2): on a 401 response, if an unauthorized handler is
 *   registered and this request has not already been retried, attempts a
 *   single token refresh via the handler and retries the original request
 *   exactly once. A failed refresh (or a 401 on the retry itself) surfaces
 *   the error to the caller rather than looping.
 */
export async function apiFetch<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  return (await apiFetchWithStatus<T>(path, options)).data;
}

export interface ApiResponseWithStatus<T> {
  /** The final response's HTTP status (after any refresh-and-retry). */
  status: number;
  data: T;
}

/**
 * {@link apiFetch}, plus the HTTP status of the successful response — for the
 * rare endpoint whose 2xx code itself carries meaning (e.g. bulk import's
 * `POST /admin/import-batches`: `201` created vs `200` resumed). Same auth,
 * refresh-on-401 and error behavior; `apiFetch` is implemented on top of it.
 */
export async function apiFetchWithStatus<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResponseWithStatus<T>> {
  const { json, body, headers, skipAuthRetry, ...rest } = options;
  const finalHeaders = new Headers(headers);

  finalHeaders.set('Accept', 'application/json');
  if (json !== undefined) {
    finalHeaders.set('Content-Type', 'application/json');
  }

  const token = accessTokenProvider?.() ?? null;
  if (token) {
    finalHeaders.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: finalHeaders,
    body: json !== undefined ? JSON.stringify(json) : body,
  });

  try {
    return { status: response.status, data: await parseResponse<T>(response) };
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === HTTP_UNAUTHORIZED &&
      !skipAuthRetry &&
      unauthorizedHandler
    ) {
      const refreshed = await unauthorizedHandler();
      if (refreshed) {
        return apiFetchWithStatus<T>(path, { ...options, skipAuthRetry: true });
      }
    }
    throw error;
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.status === HTTP_NO_CONTENT) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const payload: unknown = isJson
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    if (isApiErrorBody(payload)) {
      throw new ApiError(payload.statusCode, payload.code, payload.message);
    }
    const message =
      typeof payload === 'string' && payload.length > 0
        ? payload
        : response.statusText;
    throw new ApiError(response.status, 'UNKNOWN_ERROR', message);
  }

  return payload as T;
}
