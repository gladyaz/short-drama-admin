/**
 * The error envelope every backend error is serialized to by the NestJS
 * `AppExceptionFilter`: `{ statusCode, code, message }`.
 */
export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
}

/** Runtime type guard for the backend error envelope. */
export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const body = value as Record<string, unknown>;
  return (
    typeof body.statusCode === 'number' &&
    typeof body.code === 'string' &&
    typeof body.message === 'string'
  );
}

/**
 * A typed API error carrying the HTTP status plus the backend's structured
 * error `code` and human-readable `message`. Thrown by `apiFetch` for any
 * non-2xx response so callers can branch on `error.code` /
 * `error.status` rather than parsing strings.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    // Restore the prototype chain for `instanceof` across the TS/ES target.
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}
