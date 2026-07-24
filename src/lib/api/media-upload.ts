import { apiFetch } from './client';
import type { CreateMediaUploadResponseDto } from './types';

/**
 * New-episode draft creation — REAL as of 11C-A6.
 *
 * `POST /admin/media` DOES exist on the real backend (see
 * `short-drama-backend/src/media/admin-media.controller.ts` and
 * `create-media-upload.dto.ts`): it creates a `draft` media row plus a
 * short-lived presigned upload URL, and requires both a valid access token
 * and the `admin` role (`JwtAuthGuard` + `AdminGuard`) — `apiFetch` attaches
 * the bearer token automatically.
 *
 * This function is scoped to draft-create ONLY. It does not perform the
 * byte transfer itself — that is handled separately by an
 * {@link import('../upload/upload-adapter').UploadAdapter} (a
 * `MockUploadAdapter` in this credential-free slice, since there is no real
 * R2 bucket behind the presigned URL yet — see
 * `src/lib/upload/upload-adapter.ts`) — and it never calls
 * `POST /admin/media/:id/complete-upload` or `.../publish`: with no real
 * object ever landing at the presigned key, a real `complete-upload` call
 * would legitimately fail (`MEDIA_FILE_NOT_FOUND`), so this client
 * deliberately does not paper over that by calling it anyway.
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
  /** Passed through to the presigned PUT URL's `Content-Type`, if provided. */
  contentType?: string;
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
