import { ApiError } from '../api';
import {
  UploadFailedError,
  UploadNetworkError,
  UploadTimeoutError,
} from '../upload/xhr-upload-adapter';
import { formatPosterSize, MAX_POSTER_BYTES } from './poster-file-validation';

/**
 * Turns any failure from the three-step poster flow (presign-init -> PUT ->
 * complete) into one actionable sentence for an admin.
 *
 * Two rules shape every message here:
 *
 *  1. NEVER claim or imply the saved poster changed. Every backend failure in
 *     this flow leaves `Series.coverImageKey` untouched by contract, so the
 *     copy says so plainly rather than leaving the admin unsure what state the
 *     series is actually in.
 *  2. NEVER surface a raw storage error, presigned URL, or object key. Those
 *     are internal and, in the URL's case, credential-bearing.
 *
 * Anything genuinely unrecognized falls through to a generic retry message
 * rather than being swallowed — the caller still shows it to the user.
 */

/** Which step failed, so the copy can name the right stage. */
export type PosterFlowStage = 'presign' | 'transfer' | 'complete' | 'remove';

const SUPERSEDED_MESSAGE =
  'A newer poster selection replaced this upload. The saved poster is unchanged — re-select the image you want and try again.';

function messageForApiError(error: ApiError, stage: PosterFlowStage): string {
  switch (error.code) {
    case 'SERIES_COVER_KEY_SUPERSEDED':
      return SUPERSEDED_MESSAGE;
    case 'SERIES_COVER_KEY_INVALID':
      return 'That upload could not be matched to this series. The saved poster is unchanged — try uploading again.';
    case 'SERIES_COVER_CONTENT_TYPE_NOT_ALLOWED':
      return 'The uploaded file was not a JPG, PNG, or WebP image. The saved poster is unchanged.';
    case 'SERIES_COVER_SIZE_OUT_OF_BOUND':
      return `The uploaded file was empty or larger than ${formatPosterSize(MAX_POSTER_BYTES)}. The saved poster is unchanged.`;
    case 'MEDIA_FILE_NOT_FOUND':
      return 'The uploaded image could not be found in storage. The saved poster is unchanged — try uploading again.';
    case 'SERIES_NOT_FOUND':
      return 'This series no longer exists. Refresh the series list.';
    default:
      break;
  }

  // Status-based fallback for anything without a poster-specific code.
  if (error.status === 401) {
    // `apiFetch` already attempts one silent refresh and, failing that, routes
    // to the app's existing sign-out handling. This copy only matters if the
    // admin is still looking at the panel when it surfaces.
    return 'Your session expired. Sign in again to continue.';
  }
  if (error.status === 403) {
    return 'You do not have permission to change this poster.';
  }
  if (error.status === 429) {
    return 'Too many upload attempts. Wait a moment and try again.';
  }
  if (error.status >= 500) {
    return stage === 'remove'
      ? 'The server could not remove the poster. The current poster is unchanged — try again.'
      : 'The server had a problem. The saved poster is unchanged — try again.';
  }
  if (error.status === 400) {
    return stage === 'presign'
      ? `That image was rejected before uploading. Use a JPG, PNG, or WebP under ${formatPosterSize(MAX_POSTER_BYTES)}.`
      : 'The uploaded image could not be verified. The saved poster is unchanged.';
  }

  return error.message;
}

export function posterErrorMessage(
  error: unknown,
  stage: PosterFlowStage,
): string {
  if (error instanceof ApiError) {
    return messageForApiError(error, stage);
  }

  // Byte-transfer failures. The presigned URL and raw status are deliberately
  // not echoed into user-facing copy.
  if (error instanceof UploadTimeoutError) {
    return 'The upload timed out. The saved poster is unchanged — try again.';
  }
  if (error instanceof UploadNetworkError) {
    return 'The upload failed because of a network problem. The saved poster is unchanged — try again.';
  }
  if (error instanceof UploadFailedError) {
    return 'Storage rejected the upload. The saved poster is unchanged — try again.';
  }

  if (stage === 'remove') {
    return 'Could not remove the poster. The current poster is unchanged — try again.';
  }
  if (stage === 'presign') {
    return 'Could not prepare the upload. The saved poster is unchanged — try again.';
  }
  return 'The upload did not finish. The saved poster is unchanged — try again.';
}
