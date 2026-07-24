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

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  /**
   * A JSON-serializable request body. When provided, it is stringified and the
   * `Content-Type: application/json` header is set automatically.
   */
  json?: unknown;
  /** Raw body, for the rare non-JSON case. Ignored when `json` is set. */
  body?: BodyInit | null;
}

/**
 * The single typed fetch wrapper for the backend API.
 *
 * - Prefixes `API_BASE_URL`.
 * - Serializes a `json` body and sets JSON headers.
 * - Attaches the in-memory access token (A2) when a provider is registered.
 * - Parses JSON responses and throws a typed {@link ApiError} on any non-2xx,
 *   preserving the backend's `{ statusCode, code, message }` envelope.
 */
export async function apiFetch<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { json, body, headers, ...rest } = options;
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

  return parseResponse<T>(response);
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
