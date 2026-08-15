/**
 * Client-side validation for the Series poster file picker. Runs entirely in
 * the browser, before any network request — nothing here uploads or touches
 * the backend.
 *
 * These bounds MIRROR the backend's own policy (`series-cover.constants.ts` at
 * backend commit `3190d93`) so an obviously-invalid file is rejected instantly
 * and offline instead of after a wasted presign round trip. They are a UX
 * convenience only: the backend re-validates the declared values at presign
 * time AND independently re-checks the real object's R2-reported content type
 * and size at complete time, so it remains the authority.
 *
 * Deliberately separate from `../media/file-validation.ts`, which describes the
 * ~2 GiB `video/mp4` episode-source upload — a completely different allow-list
 * and ceiling. Sharing one module would force one of the two to lie.
 */

/**
 * The backend's CLOSED allow-list (`ALLOWED_SERIES_COVER_CONTENT_TYPES`).
 *
 * Notably absent, and rejected on purpose: `image/svg+xml` (SVG can embed
 * script and external references, an XSS/SSRF-adjacent risk the backend
 * contract explicitly excludes) and `image/gif` (simply not in the backend's
 * allow-list — a GIF would be rejected at presign, so accepting it here would
 * only produce a confusing round trip).
 */
export const POSTER_ACCEPTED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type PosterMimeType = (typeof POSTER_ACCEPTED_MIME_TYPES)[number];

/**
 * 10 MiB — the exact `MAX_SERIES_COVER_UPLOAD_BYTES` the backend enforces.
 * A file of EXACTLY this size is valid (the backend bound is inclusive:
 * `@Max(10485760)` at presign, and the same inclusive bound at complete).
 */
export const MAX_POSTER_BYTES = 10 * 1024 * 1024;

/** Value for the file input's `accept` attribute, derived from the allow-list. */
export const POSTER_ACCEPT_ATTRIBUTE = POSTER_ACCEPTED_MIME_TYPES.join(',');

export interface PosterFileValidationResult {
  valid: boolean;
  /** Present, human-readable, when `valid` is `false`. */
  reason?: string;
}

function isAcceptedMimeType(type: string): type is PosterMimeType {
  return (POSTER_ACCEPTED_MIME_TYPES as readonly string[]).includes(type);
}

/** Formats a byte count as whole megabytes, e.g. `10485760` -> `"10 MB"`. */
export function formatPosterSize(bytes: number): string {
  const BYTES_PER_MB = 1024 * 1024;
  return `${Math.round(bytes / BYTES_PER_MB)} MB`;
}

/**
 * Validates a file chosen in the poster picker.
 *
 * Unlike the episode validator, the MIME type is checked STRICTLY — an empty
 * or unrecognized `file.type` is a rejection, not a pass. That is deliberate:
 * `contentType` is not merely advisory here, it is bound into the presigned
 * PUT's signature and re-checked against R2's own metadata at complete time.
 * Guessing it from a file extension could mint a URL the upload then fails
 * against, so a file whose type the browser cannot report is refused up front
 * with an actionable message.
 */
export function validatePosterFile(
  file: File,
  maxBytes: number = MAX_POSTER_BYTES,
): PosterFileValidationResult {
  if (!isAcceptedMimeType(file.type)) {
    return {
      valid: false,
      reason: 'Use JPG, PNG, or WebP.',
    };
  }
  if (file.size <= 0) {
    return {
      valid: false,
      reason: 'That file is empty. Choose a valid image.',
    };
  }
  if (file.size > maxBytes) {
    return {
      valid: false,
      reason: `Poster must be ${formatPosterSize(maxBytes)} or smaller.`,
    };
  }
  return { valid: true };
}
