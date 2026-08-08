/**
 * Client-side validation for the episode upload file picker (11C-A6). Runs
 * entirely in the browser, before any network request — nothing here
 * uploads or touches the backend.
 */

/**
 * Default ceiling when `VITE_MAX_UPLOAD_BYTES` is unset or invalid, AND the
 * hard ceiling any CONFIGURED override is clamped against (see
 * `parseConfiguredMaxUploadBytes`) — this value can never be exceeded by
 * {@link MAX_UPLOAD_BYTES}, regardless of what `.env` says.
 *
 * Deliberately `2^31 - 1` and not a round 2 GiB: the backend records the
 * declared size in `Video.expectedSizeBytes`, a Prisma `Int` (Postgres
 * 4-byte `integer`, max 2147483647), and rejects anything larger at
 * `POST /admin/media`. A round 2 GiB here would be one byte over that, so a
 * file of exactly 2147483648 bytes would pass this check and then fail at
 * the backend — the worst place to learn a file is too big, after the
 * operator has already picked it. Keeping the two ceilings identical means
 * the rejection always happens here, instantly and offline — and CLAMPING
 * (not just defaulting to) this value means a misconfigured `.env` (this
 * repo's own `.env.example` once shipped
 * `VITE_MAX_UPLOAD_BYTES=2147483648` — exactly one byte over this ceiling)
 * can never resurrect the same bug via an explicit override; it is
 * structurally impossible for {@link MAX_UPLOAD_BYTES} to exceed this.
 */
const DEFAULT_MAX_UPLOAD_BYTES = 2_147_483_647;

function parseConfiguredMaxUploadBytes(): number {
  const raw = import.meta.env.VITE_MAX_UPLOAD_BYTES;
  if (!raw) {
    return DEFAULT_MAX_UPLOAD_BYTES;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_MAX_UPLOAD_BYTES;
  }
  // Clamp: a configured override above DEFAULT_MAX_UPLOAD_BYTES is capped,
  // never trusted outright — see that constant's doc comment for why.
  return Math.min(parsed, DEFAULT_MAX_UPLOAD_BYTES);
}

/**
 * Maximum allowed size (bytes) for a source video file selected in the
 * upload form. Overridable per environment via `VITE_MAX_UPLOAD_BYTES` (see
 * `.env.example`) without a code change; falls back to, and is unconditionally
 * clamped against, {@link DEFAULT_MAX_UPLOAD_BYTES} — see that constant's doc
 * comment. Resolved once at module load (matching how every other `VITE_*`
 * value is consumed in this codebase, e.g. `VITE_API_BASE_URL` in
 * `src/lib/api/client.ts`).
 */
export const MAX_UPLOAD_BYTES = parseConfiguredMaxUploadBytes();

const ALLOWED_MIME_TYPES = new Set(['video/mp4']);
const ALLOWED_EXTENSION = '.mp4';

export interface FileValidationResult {
  valid: boolean;
  /** Present, human-readable, when `valid` is `false`. */
  reason?: string;
}

function hasMp4Extension(filename: string): boolean {
  return filename.toLowerCase().endsWith(ALLOWED_EXTENSION);
}

/** Formats a byte count as a whole-number megabyte string, e.g. `2048` -> `"0 MB"`, `2 * 1024 ** 3` -> `"2048 MB"`. */
export function formatFileSize(bytes: number): string {
  const BYTES_PER_MB = 1024 * 1024;
  return `${Math.round(bytes / BYTES_PER_MB)} MB`;
}

/**
 * Validates a file selected for episode upload: it must be an MP4 (checked
 * by extension, and by MIME type when the browser/OS reports a non-empty
 * one — some platforms report an empty `type` for video files, so an empty
 * MIME type alone is not treated as a rejection) and no larger than
 * `maxBytes` (defaults to {@link MAX_UPLOAD_BYTES}; overridable per call so
 * this can be unit-tested against small limits without allocating huge
 * buffers).
 */
export function validateUploadFile(
  file: File,
  maxBytes: number = MAX_UPLOAD_BYTES,
): FileValidationResult {
  if (!hasMp4Extension(file.name)) {
    return { valid: false, reason: 'Only .mp4 video files are supported.' };
  }
  if (file.type !== '' && !ALLOWED_MIME_TYPES.has(file.type)) {
    return { valid: false, reason: 'Only .mp4 video files are supported.' };
  }
  if (file.size <= 0) {
    return { valid: false, reason: 'Selected file is empty.' };
  }
  if (file.size > maxBytes) {
    return {
      valid: false,
      reason: `File is too large. Maximum allowed size is ${formatFileSize(maxBytes)}.`,
    };
  }
  return { valid: true };
}
