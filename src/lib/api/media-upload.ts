/**
 * New-episode upload draft creation — INTENTIONALLY NOT WIRED YET (11C-A5).
 *
 * Unlike series-CRUD or metadata `PATCH`, `POST /admin/media` DOES exist on
 * the real backend (it creates a `draft` media row plus a presigned upload
 * URL — see `short-drama-backend/src/media/admin-media.controller.ts` and
 * `create-media-upload.dto.ts`). This work unit (11C-A5) deliberately does
 * NOT call it: file selection, request-body assembly, and the mock upload
 * adapter (progress/retry/cancel) that would follow a real
 * `POST /admin/media` response are explicitly scoped to 11C-A6 (see
 * `TASK_QUEUE.md`). `EpisodeUploadForm`
 * (`src/components/media/EpisodeUploadForm.tsx`) renders the metadata fields
 * `CreateMediaUploadDto` would collect, badged accordingly, and wires its
 * submit to the seam below purely so 11C-A6 has an obvious, already-typed
 * seam to replace.
 *
 * `createMediaUploadDraft` deliberately:
 *   - never calls `apiFetch` / issues any network request, and
 *   - never resolves successfully (it always rejects with
 *     {@link MediaUploadNotWiredError}),
 * so the UI can never fabricate a "draft created" / "upload started" success
 * state ahead of 11C-A6.
 */

export interface MediaUploadFormInput {
  seriesId: string;
  title: string;
  episodeNumber: number;
  channelName: string;
  caption: string;
  category: string;
  sourceLanguage: string;
  hasEmbeddedIndonesianSubtitle: boolean;
  contentType: string;
}

export class MediaUploadNotWiredError extends Error {
  constructor() {
    super(
      'File selection and the real draft-create call land in 11C-A6 — nothing was uploaded.',
    );
    this.name = 'MediaUploadNotWiredError';
    Object.setPrototypeOf(this, MediaUploadNotWiredError.prototype);
  }
}

/** Seam for the future 11C-A6 wiring of the real `POST /admin/media` call. */
export function createMediaUploadDraft(
  input: MediaUploadFormInput,
): Promise<never> {
  void input;
  return Promise.reject(new MediaUploadNotWiredError());
}
