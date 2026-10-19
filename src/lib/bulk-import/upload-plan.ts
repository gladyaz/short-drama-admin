import type {
  ImportEpisodeItemDto,
  ImportIngestionState,
} from '../api/import-batches';
import type { LocalImportModel } from './build-manifest';
import {
  matchEpisodeFiles,
  type FileMatchStats,
  type LocalFileLike,
} from './file-matching';
import { normalizeManifestFilename } from './manifest-hash';

/**
 * UI-2: the server's view of a batch's episode rows, and the trusted
 * `rowRef → File` map the upload executor uploads from.
 *
 * The map is keyed by CANONICAL rowRef and built only from UI-1's resolved
 * matches (same session) or by re-running the same matcher against the rows'
 * registered `(seriesId, sourceFilename)` after a reload. It is never rebuilt
 * from table position or episode number, and every file is re-verified
 * against the row's registered name and size before it is used.
 */

/** One registered episode row as the server last reported it. */
export interface ServerEpisodeRow {
  rowRef: number;
  seriesId: string;
  episodeNumber: number;
  title: string;
  sourceFilename: string;
  /** The size registered at validation time — the file the batch expects. */
  sourceSizeBytes: number | null;
  mediaId: string | null;
  ingestionState: ImportIngestionState;
  /** When this state was read from the server (epoch ms; 0 = unknown). */
  readAt?: number;
  /** Lower-cased series ID, title and file name, computed once per read. */
  searchText?: string;
}

function titleOf(payload: unknown): string {
  if (payload !== null && typeof payload === 'object' && 'title' in payload) {
    const title = (payload as { title?: unknown }).title;
    return typeof title === 'string' ? title : '';
  }
  return '';
}

export function toServerEpisodeRow(
  item: ImportEpisodeItemDto,
  readAt = 0,
): ServerEpisodeRow {
  return {
    rowRef: item.rowRef,
    seriesId: item.seriesId,
    episodeNumber: item.episodeNumber,
    title: titleOf(item.payload),
    sourceFilename: item.sourceFilename,
    sourceSizeBytes: item.sourceSizeBytes,
    mediaId: item.mediaId,
    ingestionState: item.ingestionState,
    readAt,
    searchText:
      `${item.seriesId} ${titleOf(item.payload)} ${item.sourceFilename}`.toLowerCase(),
  };
}

/** Rows whose next step is a source upload (a new draft, or an unfinished one). */
const NEEDS_UPLOAD: ReadonlySet<ImportIngestionState> = new Set([
  'not_prepared',
  'awaiting_upload',
]);

export function needsUpload(state: ImportIngestionState): boolean {
  return NEEDS_UPLOAD.has(state);
}

export interface IngestionCounts {
  total: number;
  invalid: number;
  skipped: number;
  notPrepared: number;
  awaitingUpload: number;
  processing: number;
  ready: number;
  failed: number;
  /** `notPrepared + awaitingUpload` — the rows that still need a file. */
  needsUpload: number;
}

const COUNT_KEY: Record<
  ImportIngestionState,
  Exclude<keyof IngestionCounts, 'total' | 'needsUpload'>
> = {
  invalid: 'invalid',
  skipped_exists: 'skipped',
  not_prepared: 'notPrepared',
  awaiting_upload: 'awaitingUpload',
  processing: 'processing',
  ready: 'ready',
  failed: 'failed',
};

/**
 * Counts by the backend's DERIVED `ingestionState` — never by registration
 * `disposition`, which says nothing about whether a row was already
 * uploaded (a resumed batch can be mostly `ready`).
 */
export function countIngestion(
  rows: Iterable<{ ingestionState: ImportIngestionState }>,
): IngestionCounts {
  const counts: IngestionCounts = {
    total: 0,
    invalid: 0,
    skipped: 0,
    notPrepared: 0,
    awaitingUpload: 0,
    processing: 0,
    ready: 0,
    failed: 0,
    needsUpload: 0,
  };
  for (const row of rows) {
    counts.total += 1;
    counts[COUNT_KEY[row.ingestionState]] += 1;
  }
  counts.needsUpload = counts.notPrepared + counts.awaitingUpload;
  return counts;
}

/**
 * Same-session map: UI-1 already matched every canonical episode row to a
 * File; carry exactly those matches over, keyed by canonical rowRef.
 */
export function fileMapFromLocalModel<TFile extends LocalFileLike>(
  model: LocalImportModel<TFile>,
): Map<number, TFile> {
  const files = new Map<number, TFile>();
  for (const row of model.prepared?.episodeRows ?? []) {
    const match = model.episodes[row.sourceIndex]?.match;
    if (match?.status === 'matched') {
      files.set(row.rowRef, match.file);
    }
  }
  return files;
}

export interface FileProblem {
  code: string;
  message: string;
}

export type FileCheck = { ok: true } | ({ ok: false } & FileProblem);

/**
 * The executor's last line of defence: the File must still be the one the
 * row registered — same normalized name, same size (and, when given, the
 * size the upload instruction was signed for). A different local file is
 * never uploaded.
 */
export function checkFileForRow(
  file: LocalFileLike | undefined,
  row: Pick<ServerEpisodeRow, 'sourceFilename' | 'sourceSizeBytes'>,
  signedSizeBytes?: number,
): FileCheck {
  if (!file) {
    return {
      ok: false,
      code: 'FILE_REQUIRED',
      message: `Select "${row.sourceFilename}" again to upload it.`,
    };
  }
  if (normalizeManifestFilename(file.name) !== row.sourceFilename) {
    return {
      ok: false,
      code: 'FILE_MISMATCH',
      message: `The selected file "${file.name}" is not "${row.sourceFilename}".`,
    };
  }
  if (row.sourceSizeBytes === null || file.size !== row.sourceSizeBytes) {
    return {
      ok: false,
      code: 'FILE_MISMATCH',
      message: `"${file.name}" is ${file.size} bytes, but this episode was validated with ${row.sourceSizeBytes ?? 'no'} bytes. Select the original file.`,
    };
  }
  if (signedSizeBytes !== undefined && signedSizeBytes !== file.size) {
    return {
      ok: false,
      code: 'FILE_MISMATCH',
      message: `"${file.name}" does not match the size its upload link was issued for.`,
    };
  }
  return { ok: true };
}

export interface ReselectResult<TFile extends LocalFileLike> {
  files: Map<number, TFile>;
  /** Rows that need a file but got none, an ambiguous one, or the wrong size. */
  unresolved: Map<number, FileProblem>;
  stats: FileMatchStats;
}

/**
 * After a reload (or for rows still missing files), match newly selected
 * files to ONLY the rows that still need an upload, with UI-1's matcher and
 * every batch series as a known folder name, then verify each match against
 * the registered name and size.
 */
export function matchFilesForRows<TFile extends LocalFileLike>(
  rows: readonly ServerEpisodeRow[],
  selected: readonly TFile[],
): ReselectResult<TFile> {
  const needing = rows.filter((row) => needsUpload(row.ingestionState));
  const { matches, stats } = matchEpisodeFiles(
    needing.map((row) => ({
      key: row.rowRef,
      seriesId: row.seriesId,
      sourceFilename: row.sourceFilename,
    })),
    selected,
    { knownSeriesIds: rows.map((row) => row.seriesId) },
  );

  const files = new Map<number, TFile>();
  const unresolved = new Map<number, FileProblem>();
  for (const row of needing) {
    const match = matches.get(row.rowRef);
    if (match?.status === 'matched') {
      const check = checkFileForRow(match.file, row);
      if (check.ok) {
        files.set(row.rowRef, match.file);
      } else {
        unresolved.set(row.rowRef, {
          code: check.code,
          message: check.message,
        });
      }
    } else if (match?.status === 'ambiguous') {
      unresolved.set(row.rowRef, {
        code: 'SOURCE_FILE_AMBIGUOUS',
        message: `Several selected files are named "${row.sourceFilename}". Select a folder where each series' videos sit in a folder named after its series ID.`,
      });
    } else {
      unresolved.set(row.rowRef, {
        code: 'FILE_REQUIRED',
        message: `Select "${row.sourceFilename}" to upload it.`,
      });
    }
  }
  return { files, unresolved, stats };
}
