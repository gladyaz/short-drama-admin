/**
 * Client-side validation for the episode upload file picker (11C-A6). Runs
 * entirely in the browser, before any network request — nothing here
 * uploads or touches the backend.
 */

/** 2 GiB, in bytes — the default ceiling when `VITE_MAX_UPLOAD_BYTES` is unset or invalid. */
const DEFAULT_MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;

function parseConfiguredMaxUploadBytes(): number {
  const raw = import.meta.env.VITE_MAX_UPLOAD_BYTES;
  if (!raw) {
    return DEFAULT_MAX_UPLOAD_BYTES;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_MAX_UPLOAD_BYTES;
  }
  return parsed;
}

/**
 * Maximum allowed size (bytes) for a source video file selected in the
 * upload form. Overridable per environment via `VITE_MAX_UPLOAD_BYTES` (see
 * `.env.example`) without a code change; falls back to
 * {@link DEFAULT_MAX_UPLOAD_BYTES} when unset, non-numeric, or non-positive.
 * Resolved once at module load (matching how every other `VITE_*` value is
 * consumed in this codebase, e.g. `VITE_API_BASE_URL` in `src/lib/api/client.ts`).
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
