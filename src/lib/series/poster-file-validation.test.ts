import { describe, expect, it } from 'vitest';
import {
  MAX_POSTER_BYTES,
  POSTER_ACCEPT_ATTRIBUTE,
  POSTER_ACCEPTED_MIME_TYPES,
  validatePosterFile,
} from './poster-file-validation';

/**
 * These bounds must stay identical to the backend's
 * `series-cover.constants.ts`. Drift in either direction is a real defect:
 * looser here means a wasted presign round trip and a confusing late
 * rejection; stricter here means silently refusing files the platform accepts.
 */

/**
 * Builds a `File` of an exact byte length without allocating that many bytes —
 * a real 10 MiB buffer per test would be wasteful, and `size` is all the
 * validator reads.
 */
function fileOfSize(bytes: number, type: string, name = 'poster'): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: bytes });
  return file;
}

describe('validatePosterFile', () => {
  it('accepts the three MIME types the backend allows', () => {
    for (const type of POSTER_ACCEPTED_MIME_TYPES) {
      expect(validatePosterFile(fileOfSize(1024, type)).valid).toBe(true);
    }
  });

  it('rejects SVG — it can embed script, and the backend excludes it', () => {
    const result = validatePosterFile(
      fileOfSize(1024, 'image/svg+xml', 'poster.svg'),
    );

    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/JPG, PNG, or WebP/i);
  });

  it('rejects GIF, which the backend allow-list does not include', () => {
    expect(validatePosterFile(fileOfSize(1024, 'image/gif')).valid).toBe(false);
  });

  it('rejects a video file', () => {
    expect(
      validatePosterFile(fileOfSize(1024, 'video/mp4', 'episode.mp4')).valid,
    ).toBe(false);
  });

  it('rejects a PDF and other arbitrary binaries', () => {
    expect(validatePosterFile(fileOfSize(1024, 'application/pdf')).valid).toBe(
      false,
    );
    expect(
      validatePosterFile(fileOfSize(1024, 'application/octet-stream')).valid,
    ).toBe(false);
  });

  it('rejects a file whose type the browser could not determine', () => {
    // Strict on purpose: contentType is bound into the presigned signature,
    // so guessing it would mint a URL the upload then fails against.
    expect(validatePosterFile(fileOfSize(1024, '')).valid).toBe(false);
  });

  it('rejects a zero-byte file', () => {
    const result = validatePosterFile(fileOfSize(0, 'image/png'));

    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/empty/i);
  });

  it('accepts a file of exactly the 10 MiB maximum (inclusive bound)', () => {
    expect(MAX_POSTER_BYTES).toBe(10 * 1024 * 1024);
    expect(
      validatePosterFile(fileOfSize(MAX_POSTER_BYTES, 'image/jpeg')).valid,
    ).toBe(true);
  });

  it('rejects a file one byte over the maximum, naming the limit', () => {
    const result = validatePosterFile(
      fileOfSize(MAX_POSTER_BYTES + 1, 'image/jpeg'),
    );

    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/10 MB or smaller/i);
  });
});

describe('POSTER_ACCEPT_ATTRIBUTE', () => {
  it('offers exactly the allowed types to the native file picker', () => {
    expect(POSTER_ACCEPT_ATTRIBUTE).toBe('image/jpeg,image/png,image/webp');
  });
});
