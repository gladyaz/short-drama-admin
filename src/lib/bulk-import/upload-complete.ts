import { ApiError } from '../api/errors';
import type {
  ImportEpisodeItemDto,
  ImportIngestionState,
} from '../api/import-batches';
import { withRetry, type Sleep } from './request-pacing';
import { issueFromApiError, type UploadIssue } from './upload-errors';
import {
  HANDED_OFF,
  isSessionWide,
  VERIFICATION_FAILURES,
} from './upload-session-rules';
import type { UploadSessionApi } from './upload-session-types';

/**
 * Confirms one successful PUT with the EXISTING complete-upload route and
 * resolves every ambiguous answer without ever re-preparing the row:
 *
 * - OK → the backend pipeline owns the row (`processing`).
 * - A verification refusal → the object in storage is wrong or missing;
 *   only a fresh PUT can fix it.
 * - A session-wide failure (signed out, throttled, offline) → pause the
 *   whole session; Resume confirms again without re-uploading.
 * - Anything else (a repeat refusal, a lost answer, a 5xx) → read the row:
 *   already handed off → done; still a draft → complete once more;
 *   otherwise "uploaded, not confirmed".
 */

export type CompleteOutcome =
  | { kind: 'handed_off'; state: ImportIngestionState }
  | { kind: 'reupload'; code: string }
  | { kind: 'pause'; issue: UploadIssue }
  | { kind: 'unconfirmed' };

export interface ConfirmUploadParams {
  api: UploadSessionApi;
  batchId: string;
  rowRef: number;
  mediaId: string;
  signal: AbortSignal;
  wait?: Sleep;
}

const UNCONFIRMED: CompleteOutcome = { kind: 'unconfirmed' };
const PROCESSING: CompleteOutcome = { kind: 'handed_off', state: 'processing' };

function failureOutcome(error: unknown): CompleteOutcome {
  return isSessionWide(error)
    ? { kind: 'pause', issue: issueFromApiError(error) }
    : UNCONFIRMED;
}

export async function confirmUpload(
  params: ConfirmUploadParams,
): Promise<CompleteOutcome> {
  const { api, mediaId, signal, wait } = params;
  try {
    await withRetry(() => api.complete(mediaId), { wait, signal });
    return PROCESSING;
  } catch (error) {
    if (error instanceof ApiError && VERIFICATION_FAILURES.has(error.code)) {
      return { kind: 'reupload', code: error.code };
    }
    if (isSessionWide(error)) return failureOutcome(error);
  }
  return resolveUnconfirmed(params);
}

async function resolveUnconfirmed({
  api,
  batchId,
  rowRef,
  mediaId,
  signal,
  wait,
}: ConfirmUploadParams): Promise<CompleteOutcome> {
  let item: ImportEpisodeItemDto | null;
  try {
    item = await withRetry(() => api.fetchRow(batchId, rowRef, { signal }), {
      wait,
      signal,
    });
  } catch (error) {
    return failureOutcome(error);
  }
  if (!item || item.mediaId !== mediaId) return UNCONFIRMED;
  if (HANDED_OFF.has(item.ingestionState)) {
    return { kind: 'handed_off', state: item.ingestionState };
  }
  if (item.ingestionState !== 'awaiting_upload') return UNCONFIRMED;
  try {
    await api.complete(mediaId);
    return PROCESSING;
  } catch (error) {
    return failureOutcome(error);
  }
}
