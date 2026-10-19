import type { ImportIngestionState } from '../api/import-batches';
import { uploadIssue, type UploadIssue } from './upload-errors';
import { needsUpload, type ServerEpisodeRow } from './upload-plan';
import type {
  LearnedState,
  LocalRowState,
  LocalUploadStatus,
  SessionSnapshot,
} from './upload-session-types';

/**
 * The upload table's rows: the server's state for each row, overlaid with
 * what THIS browser session is doing to it right now.
 *
 * - Server state: the most recent of (a) the last items read and (b) what
 *   this session learned from its own API answers — freshness decides, never
 *   a ranking of states (a just-retried transcode must not be hidden by an
 *   older `failed` read).
 * - Local executor state (queued, uploading, error, …) overlays it while it
 *   is in flight or failed. Local state is never persisted: after a reload
 *   the server state is all there is.
 */

export type UploadCategory =
  | 'needs_upload'
  | 'uploading'
  | 'processing'
  | 'ready'
  | 'failed'
  | 'skipped'
  | 'invalid';

export interface UploadRowView {
  rowRef: number;
  seriesId: string;
  episodeNumber: number;
  title: string;
  sourceFilename: string;
  sizeBytes: number | null;
  /** Backend ingestion state (freshest known). */
  server: ImportIngestionState;
  local: LocalRowState | null;
  hasFile: boolean;
  category: UploadCategory;
  /** An issue to show: local first, else a server-side failure. */
  issue: UploadIssue | null;
  /** Whether Retry can do anything for this row. */
  retryable: boolean;
  searchText: string;
}

const IN_FLIGHT: ReadonlySet<LocalUploadStatus> = new Set([
  'queued',
  'preparing',
  'uploading',
  'completing',
]);

const SERVER_CATEGORY: Record<ImportIngestionState, UploadCategory> = {
  invalid: 'invalid',
  skipped_exists: 'skipped',
  not_prepared: 'needs_upload',
  awaiting_upload: 'needs_upload',
  processing: 'processing',
  ready: 'ready',
  failed: 'failed',
};

export function freshestState(
  row: ServerEpisodeRow,
  learned: LearnedState | undefined,
): ImportIngestionState {
  if (!learned) return row.ingestionState;
  return learned.at > (row.readAt ?? 0) ? learned.state : row.ingestionState;
}

function categoryOf(
  server: ImportIngestionState,
  local: LocalRowState | null,
): UploadCategory {
  if (local && IN_FLIGHT.has(local.status)) return 'uploading';
  if (local?.status === 'error') return 'failed';
  if (local?.status === 'paused' && needsUpload(server)) return 'needs_upload';
  return SERVER_CATEGORY[server];
}

function issueOf(
  server: ImportIngestionState,
  local: LocalRowState | null,
  category: UploadCategory,
  fileAvailable: boolean,
): UploadIssue | null {
  if (category === 'failed' && local?.status === 'error' && local.issue) {
    return local.issue;
  }
  if (category === 'failed' && server === 'failed') {
    return uploadIssue('TRANSCODE_FAILED');
  }
  if (category === 'needs_upload' && !fileAvailable) {
    return uploadIssue('FILE_REQUIRED');
  }
  return null;
}

/**
 * Whether an action can do anything for the row right now. A row that still
 * needs an upload but has no File in this browser cannot be retried — it
 * needs re-selected media first — unless its bytes are already uploaded and
 * only the server confirmation is missing.
 */
function isRetryable(
  server: ImportIngestionState,
  local: LocalRowState | null,
  fileAvailable: boolean,
): boolean {
  if (local && IN_FLIGHT.has(local.status)) return false;
  if (local?.uploaded) return true;
  if (needsUpload(server) && !fileAvailable) return false;
  if (local?.status === 'error') return true;
  return server === 'failed' || needsUpload(server);
}

export function buildUploadRows(
  serverRows: ReadonlyMap<number, ServerEpisodeRow>,
  snapshot: SessionSnapshot | null,
  hasFile: (rowRef: number) => boolean,
): UploadRowView[] {
  const views: UploadRowView[] = [];
  for (const row of serverRows.values()) {
    const server = freshestState(row, snapshot?.serverStates.get(row.rowRef));
    const local = snapshot?.rows.get(row.rowRef) ?? null;
    const category = categoryOf(server, local);
    const fileAvailable = hasFile(row.rowRef);
    views.push({
      rowRef: row.rowRef,
      seriesId: row.seriesId,
      episodeNumber: row.episodeNumber,
      title: row.title,
      sourceFilename: row.sourceFilename,
      sizeBytes: row.sourceSizeBytes,
      server,
      local,
      hasFile: fileAvailable,
      category,
      issue: issueOf(server, local, category, fileAvailable),
      retryable: isRetryable(server, local, fileAvailable),
      searchText:
        row.searchText ??
        `${row.seriesId} ${row.title} ${row.sourceFilename}`.toLowerCase(),
    });
  }
  // Server rows are kept in rowRef order (items are read in rowRef order and
  // refreshes only replace existing keys), so no sort per snapshot.
  return views;
}

export type UploadFilter =
  | 'all'
  | 'needs_upload'
  | 'uploading'
  | 'processing'
  | 'ready'
  | 'failed'
  | 'skipped';

export function filterUploadRows(
  rows: readonly UploadRowView[],
  filter: UploadFilter,
  search: string,
): UploadRowView[] {
  const needle = search.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (filter === 'all' || row.category === filter) &&
      (needle === '' || row.searchText.includes(needle)),
  );
}

export type UploadCounts = Record<UploadCategory, number>;

export function countUploadRows(rows: readonly UploadRowView[]): UploadCounts {
  const counts: UploadCounts = {
    needs_upload: 0,
    uploading: 0,
    processing: 0,
    ready: 0,
    failed: 0,
    skipped: 0,
    invalid: 0,
  };
  for (const row of rows) counts[row.category] += 1;
  return counts;
}
