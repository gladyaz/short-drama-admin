import { apiFetch } from './client';
import type { CreateMediaUploadResponseDto } from './types';

/**
 * New-episode draft creation — REAL as of 11C-A6, hardened by Slice 11L
 * (work unit 11L-A2) to send the two fields the backend now REQUIRES.
 *
 * `POST /admin/media` DOES exist on the real backend (see
 * `short-drama-backend/src/media/admin-media.controller.ts` and
 * `create-media-upload.dto.ts`): it creates a `draft` media row plus a
 * short-lived presigned upload URL, and requires both a valid access token
 * and the `admin` role (`JwtAuthGuard` + `AdminGuard`) — `apiFetch` attaches
 * the bearer token automatically.
 *
 * This function is scoped to draft-create ONLY. It does not perform the byte
 * transfer itself — that is handled separately by an
 * {@link import('../upload/upload-adapter').UploadAdapter} (the real
 * `XhrUploadAdapter` by default as of 11L-A2, injectable with
 * `MockUploadAdapter` for tests — see `src/lib/upload/upload-adapter.ts` and
 * `src/lib/upload/xhr-upload-adapter.ts`) — and does not call
 * `POST /admin/media/:id/complete-upload` or `.../publish` itself; those are
 * separate calls made once the byte transfer finishes (see
 * `EpisodeUploadForm`).
 */
export interface CreateMediaUploadInput {
  seriesId: string;
  title: string;
  episodeNumber: number;
  channelName: string;
  caption: string;
  category: string;
  sourceLanguage: string;
  hasEmbeddedIndonesianSubtitle: boolean;
  durationSeconds?: number;
  width?: number;
  height?: number;
  /**
   * Work unit 11L-B2: the number of bytes about to be `PUT` to the presigned
   * URL. REQUIRED — the backend persists this as the server-recorded
   * expectation `complete-upload` later verifies R2's real object size
   * against (`1..2147483647`, the Postgres `Int` ceiling), so it can never be
   * omitted or restated later without defeating that check.
   */
  sizeBytes: number;
  /**
   * Work unit 11L-B2: bound into the presigned PUT's signature. The backend
   * accepts EXACTLY `'video/mp4'` (a closed one-value allow-list, not a
   * general MIME whitelist) — see `UPLOAD_CONTENT_TYPE` in
   * `src/lib/upload/xhr-upload-adapter.ts`, the single source of truth for
   * this literal on the client side.
   */
  contentType: 'video/mp4';
}

/** `POST /admin/media` — creates a `draft` media row and a presigned upload URL. */
export function createMediaUpload(
  input: CreateMediaUploadInput,
): Promise<CreateMediaUploadResponseDto> {
  return apiFetch<CreateMediaUploadResponseDto>('/admin/media', {
    method: 'POST',
    json: input,
  });
}
