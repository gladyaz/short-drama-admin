import { apiFetch } from './client';
import type { AdminMediaDto } from './types';

/**
 * Episode metadata edit — REAL as of Slice #4 (work unit 11F-6), against the
 * frozen contract's `PATCH /admin/media/:id`
 * (`short-drama-backend/src/media/admin-media.controller.ts`,
 * `update-media-metadata.dto.ts`). Accepts any subset of the 7 editable
 * fields below; the backend 400s on an entirely empty body
 * (`EMPTY_MEDIA_METADATA_UPDATE`) and 409s on a duplicate
 * `(seriesId, episodeNumber)` within the same series
 * (`DUPLICATE_EPISODE_NUMBER`, work unit 11F-3) — both are surfaced to the
 * caller via the thrown `ApiError`, not swallowed.
 */

export interface UpdateMediaMetadataInput {
  title?: string;
  caption?: string;
  category?: string;
  channelName?: string;
  sourceLanguage?: string;
  episodeNumber?: number;
  hasEmbeddedIndonesianSubtitle?: boolean;
}

/** `PATCH /admin/media/:id` — a partial metadata edit. */
export function updateMediaMetadata(
  id: string,
  input: UpdateMediaMetadataInput,
): Promise<AdminMediaDto> {
  return apiFetch<AdminMediaDto>(`/admin/media/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    json: input,
  });
}
