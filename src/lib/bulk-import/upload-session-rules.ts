import { ApiError } from '../api/errors';
import type {
  ImportIngestionState,
  ImportUploadInstructionDto,
} from '../api/import-batches';
import {
  ALLOWED_SOURCE_CONTENT_TYPES,
  MAX_PREPARE_ROWS_PER_REQUEST,
} from './contract';

/**
 * The tunable constants and pure rules of the UI-2 upload executor
 * (`upload-session.ts`), kept separate so the state machine stays readable.
 */

/** Simultaneous video PUTs (and therefore complete-uploads). */
export const UPLOAD_CONCURRENCY = 3;
/** Rows per prepare-uploads request: a small rolling window (backend max 25). */
export const PREPARE_GROUP_SIZE = Math.min(
  UPLOAD_CONCURRENCY * 2,
  MAX_PREPARE_ROWS_PER_REQUEST,
);
/** A URL with less than this left is replaced before its PUT starts. */
export const URL_SAFETY_MARGIN_MS = 2 * 60 * 1000;
/** prepare + retry share a 60/min/IP throttle; stay well under it (~45/min). */
export const PRESIGN_BURST = 5;
export const PRESIGN_REFILL_PER_SECOND = 0.75;
export const SNAPSHOT_THROTTLE_MS = 150;

/**
 * Pause reasons that also abort the PUTs already in flight: an operator
 * pause (no reason) and a lost connection. Any other refusal (401, 429, a
 * stale batch) is the API's — bytes already streaming to storage on a
 * presigned URL are let finish (and confirmed) instead of thrown away.
 */
export const ABORTS_TRANSFERS: ReadonlySet<string> = new Set(['NETWORK_ERROR']);

/** Codes complete-upload answers when the uploaded object itself is wrong. */
export const VERIFICATION_FAILURES = new Set([
  'MEDIA_FILE_NOT_FOUND',
  'UPLOAD_SIZE_MISMATCH',
  'UPLOAD_CONTENT_TYPE_MISMATCH',
  'UPLOAD_OBJECT_EMPTY',
  'MEDIA_SOURCE_KEY_MISMATCH',
]);
/** Local states in which a row already has work queued or running. */
export const IN_HAND: ReadonlySet<string> = new Set([
  'queued',
  'preparing',
  'uploading',
  'completing',
]);

/**
 * Failures that would hit every row the same way — offline, signed out, or
 * throttled — pause the whole session (resumable) instead of burning rows
 * into errors one by one.
 */
export function isSessionWide(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof ApiError &&
      (error.status === 401 || error.status === 429))
  );
}

export const HANDED_OFF: ReadonlySet<ImportIngestionState> = new Set([
  'processing',
  'ready',
  'failed',
]);

export function uniqueSorted(rowRefs: readonly number[]): number[] {
  return [...new Set(rowRefs)].sort((a, b) => a - b);
}

export function isUsableInstruction(
  instruction: ImportUploadInstructionDto,
): boolean {
  return (
    instruction.method === 'PUT' &&
    (ALLOWED_SOURCE_CONTENT_TYPES as readonly string[]).includes(
      instruction.contentType,
    )
  );
}
