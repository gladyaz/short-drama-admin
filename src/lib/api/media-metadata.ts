/**
 * Episode metadata edit — CONTRACT-ONLY (11C-A5).
 *
 * There is no metadata `PATCH` endpoint anywhere in the real backend route
 * list for this phase (see `DECISIONS.md`, "Phase 11 credential-independent
 * Slice #2 approved..." — "metadata `PATCH`" is explicitly listed as
 * not-yet-built). `EpisodeMetadataForm`
 * (`src/components/media/EpisodeMetadataForm.tsx`) renders a badged,
 * contract-only form and wires it to the function below purely so a future
 * real implementation has an obvious, already-typed seam to drop into —
 * mirrors the `src/lib/api/series.ts` seam from 11C-A4 exactly.
 *
 * `updateMediaMetadata` deliberately:
 *   - never calls `apiFetch` / issues any network request, and
 *   - never resolves successfully (it always rejects with
 *     {@link MediaMetadataApiNotImplementedError}),
 * so the UI can never fabricate a "metadata saved" success state. When a
 * real endpoint is built, replace the body with the real `apiFetch` call
 * against the real request/response DTOs and delete
 * `MediaMetadataApiNotImplementedError`.
 */

export interface MediaMetadataFormInput {
  title: string;
  category: string;
  channelName: string;
  caption: string;
  sourceLanguage: string;
  hasEmbeddedIndonesianSubtitle: boolean;
}

export class MediaMetadataApiNotImplementedError extends Error {
  constructor() {
    super(
      'Episode metadata editing has no backend endpoint yet — this form is contract-only.',
    );
    this.name = 'MediaMetadataApiNotImplementedError';
    Object.setPrototypeOf(this, MediaMetadataApiNotImplementedError.prototype);
  }
}

/** Contract-only seam for a future metadata `PATCH /admin/media/:id` (does not exist). */
export function updateMediaMetadata(
  id: string,
  input: MediaMetadataFormInput,
): Promise<never> {
  void id;
  void input;
  return Promise.reject(new MediaMetadataApiNotImplementedError());
}
