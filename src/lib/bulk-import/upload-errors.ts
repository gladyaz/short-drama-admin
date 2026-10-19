import { ApiError } from '../api/errors';
import {
  UploadFailedError,
  UploadNetworkError,
  UploadTimeoutError,
} from '../upload/xhr-upload-adapter';

/**
 * Operator-facing text for upload-stage failures. The original code is
 * always kept next to the text for diagnostics; raw server messages, stack
 * traces and URLs are never shown.
 */
export interface UploadIssue {
  code: string;
  message: string;
}

const MESSAGES: Readonly<Record<string, string>> = {
  FILE_REQUIRED: 'File required — re-select media.',
  FILE_MISMATCH:
    'The selected file is not the one this episode was validated with.',
  UPLOAD_URL_FAILED: 'Could not create an upload link. Retry.',
  UPLOAD_LINK_EXPIRED: 'The upload link expired. Retry to get a fresh one.',
  UPLOAD_FAILED: 'The upload to storage failed. Retry.',
  UPLOAD_NETWORK_ERROR: 'The connection dropped during the upload. Retry.',
  UPLOAD_TIMEOUT: 'The upload stalled and timed out. Retry.',
  UNSUPPORTED_UPLOAD_INSTRUCTION:
    'The server returned an upload link this page cannot use. Contact engineering.',
  COMPLETE_UNCONFIRMED:
    'Uploaded, but the server has not confirmed it yet. Retry to confirm.',
  MEDIA_FILE_NOT_FOUND: 'Storage has no uploaded file for this episode. Retry.',
  UPLOAD_SIZE_MISMATCH:
    'The uploaded file size did not match. Retry with the original file.',
  UPLOAD_CONTENT_TYPE_MISMATCH: 'The uploaded file type did not match. Retry.',
  UPLOAD_OBJECT_EMPTY: 'The uploaded file was empty. Retry.',
  MEDIA_NOT_UPLOADABLE:
    'This episode can no longer receive an upload. Operator review required.',
  MEDIA_TRANSCODE_NOT_RETRYABLE:
    'Cannot retry automatically. Operator review required.',
  MEDIA_TRANSCODE_NOT_ENABLED:
    'Video processing is switched off on the server. Contact engineering.',
  MEDIA_SOURCE_KEY_MISMATCH:
    'This episode’s stored file is inconsistent. Operator review required.',
  IMPORT_MEDIA_LINK_BROKEN:
    'This row lost its link to its video. Operator review required.',
  IMPORT_ROW_STALE:
    'The catalog changed since validation. Validate the CSV again.',
  IMPORT_BATCH_STALE:
    'The catalog changed since validation (e.g. a series was archived). Validate the CSV again.',
  IMPORT_BATCH_HAS_INVALID_ROWS:
    'The batch has invalid rows. Fix them before uploading.',
  IMPORT_REGISTRATION_INCOMPLETE:
    'The batch is not fully registered. Validate again.',
  IMPORT_MANIFEST_MISMATCH:
    'The server’s copy of this import does not match. Contact engineering.',
  RETRY_FAILED: 'Retry failed on the server. Try again later.',
  NETWORK_ERROR:
    'Network interrupted. Uploads are paused; resume when you are online.',
  RATE_LIMITED: 'The server is busy. Wait a minute, then resume.',
  SESSION_EXPIRED: 'Your session ended. Sign in again to continue.',
  TRANSCODE_FAILED: 'Video processing failed. Retry.',
};

export function uploadIssue(code: string, fallback?: string): UploadIssue {
  return {
    code,
    message: MESSAGES[code] ?? fallback ?? 'Something went wrong. Retry.',
  };
}

/** A failed byte transfer (never a cancellation) as an operator issue. */
export function issueFromTransferError(error: unknown): UploadIssue {
  if (error instanceof UploadFailedError) {
    // R2 answers an expired or invalid signature with 403.
    return uploadIssue(
      error.status === 403 ? 'UPLOAD_LINK_EXPIRED' : 'UPLOAD_FAILED',
    );
  }
  if (error instanceof UploadNetworkError) {
    return uploadIssue('UPLOAD_NETWORK_ERROR');
  }
  if (error instanceof UploadTimeoutError) {
    return uploadIssue('UPLOAD_TIMEOUT');
  }
  return uploadIssue('UPLOAD_FAILED');
}

/** An API failure as an operator issue (server text never shown raw). */
export function issueFromApiError(error: unknown): UploadIssue {
  if (error instanceof ApiError) {
    if (error.status === 401) return uploadIssue('SESSION_EXPIRED');
    if (error.status === 429) return uploadIssue('RATE_LIMITED');
    return uploadIssue(error.code);
  }
  if (error instanceof TypeError) return uploadIssue('NETWORK_ERROR');
  return uploadIssue('UNEXPECTED_ERROR', 'Unexpected error. Retry.');
}
