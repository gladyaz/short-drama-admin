import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatFileSize,
  MAX_UPLOAD_BYTES,
  validateUploadFile,
} from './file-validation';

function makeFile(name: string, sizeBytes: number, type: string): File {
  // Content length doesn't need to match `sizeBytes` for these tests — every
  // assertion here goes through the explicit `maxBytes` override so no test
  // needs to allocate a real multi-gigabyte buffer.
  const file = new File([new Uint8Array(1)], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

describe('validateUploadFile', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('accepts a valid MP4 file under the size limit', () => {
    const file = makeFile('episode.mp4', 1000, 'video/mp4');

    const result = validateUploadFile(file, 5000);

    expect(result).toEqual({ valid: true });
  });

  it('accepts an MP4 file when the browser reports no MIME type (extension-only check)', () => {
    const file = makeFile('episode.mp4', 1000, '');

    const result = validateUploadFile(file, 5000);

    expect(result.valid).toBe(true);
  });

  it('rejects a non-mp4 extension even when the MIME type looks like a video', () => {
    const file = makeFile('episode.mov', 1000, 'video/quicktime');

    const result = validateUploadFile(file, 5000);

    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/only \.mp4/i);
  });

  it('rejects a file with an mp4 extension but a mismatched, non-empty MIME type', () => {
    const file = makeFile('episode.mp4', 1000, 'application/zip');

    const result = validateUploadFile(file, 5000);

    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/only \.mp4/i);
  });

  it('rejects a file larger than the configured maximum, before any upload starts', () => {
    const fiveMb = 5 * 1024 * 1024;
    const file = makeFile('episode.mp4', fiveMb + 1, 'video/mp4');

    const result = validateUploadFile(file, fiveMb);

    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/too large/i);
    expect(result.reason).toMatch(/5 MB/);
  });

  it('accepts a file exactly at the size limit (boundary, not over)', () => {
    const file = makeFile('episode.mp4', 5000, 'video/mp4');

    const result = validateUploadFile(file, 5000);

    expect(result.valid).toBe(true);
  });

  it('rejects an empty (zero-byte) file', () => {
    const file = makeFile('episode.mp4', 0, 'video/mp4');

    const result = validateUploadFile(file, 5000);

    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/empty/i);
  });

  it('uses the module-level MAX_UPLOAD_BYTES default when no override is passed', () => {
    const withinDefault = makeFile(
      'episode.mp4',
      MAX_UPLOAD_BYTES - 1,
      'video/mp4',
    );
    const overDefault = makeFile(
      'episode.mp4',
      MAX_UPLOAD_BYTES + 1,
      'video/mp4',
    );

    expect(validateUploadFile(withinDefault).valid).toBe(true);
    expect(validateUploadFile(overDefault).valid).toBe(false);
  });
});

describe('formatFileSize', () => {
  it('formats a byte count as whole megabytes', () => {
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5 MB');
    expect(formatFileSize(0)).toBe('0 MB');
  });
});

describe('MAX_UPLOAD_BYTES (VITE_MAX_UPLOAD_BYTES override)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('honors a valid, positive VITE_MAX_UPLOAD_BYTES override', async () => {
    vi.stubEnv('VITE_MAX_UPLOAD_BYTES', '12345');
    vi.resetModules();

    const fresh = await import('./file-validation');

    expect(fresh.MAX_UPLOAD_BYTES).toBe(12345);
  });

  it('falls back to the 2^31-1 default (matched to the backend ceiling) when VITE_MAX_UPLOAD_BYTES is invalid (non-numeric)', async () => {
    vi.stubEnv('VITE_MAX_UPLOAD_BYTES', 'not-a-number');
    vi.resetModules();

    const fresh = await import('./file-validation');

    expect(fresh.MAX_UPLOAD_BYTES).toBe(2_147_483_647);
  });

  it('falls back to the 2^31-1 default (matched to the backend ceiling) when VITE_MAX_UPLOAD_BYTES is unset', async () => {
    vi.stubEnv('VITE_MAX_UPLOAD_BYTES', '');
    vi.resetModules();

    const fresh = await import('./file-validation');

    expect(fresh.MAX_UPLOAD_BYTES).toBe(2_147_483_647);
  });

  it('clamps a configured override above the backend ceiling down to 2_147_483_647, never trusting it outright', async () => {
    // The exact shape of the bug this pins: a round "2 GiB" is one byte OVER
    // the backend's Postgres `Int` ceiling — this repo's own `.env.example`
    // shipped exactly this value once. The clamp must catch it regardless of
    // where the misconfiguration comes from.
    vi.stubEnv('VITE_MAX_UPLOAD_BYTES', '2147483648');
    vi.resetModules();

    const fresh = await import('./file-validation');

    expect(fresh.MAX_UPLOAD_BYTES).toBe(2_147_483_647);
  });

  it('clamps a wildly oversized override (e.g. 3 billion) down to 2_147_483_647 too', async () => {
    vi.stubEnv('VITE_MAX_UPLOAD_BYTES', '3000000000');
    vi.resetModules();

    const fresh = await import('./file-validation');

    expect(fresh.MAX_UPLOAD_BYTES).toBe(2_147_483_647);
  });
});
