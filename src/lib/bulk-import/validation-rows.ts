import type {
  EpisodeRowDisposition,
  RowIssueDto,
  SeriesRowDisposition,
} from '../api/import-batches';
import type { LocalEpisodeRow, LocalImportModel } from './build-manifest';
import type { CsvSeriesDraft } from './csv-manifest';
import { displayPath, type LocalFileLike } from './file-matching';
import { SERVER_MIRRORED_CODES, type ImportIssue } from './issues';
import type { RegistrationResult } from './registration';

/**
 * The validation table's rows: one per series draft and one per episode
 * row, with local findings and — once the server has classified the batch —
 * the server's disposition and issues merged in.
 *
 * Merge rule: the SERVER is authoritative. Once a row has a server item,
 * its status comes from the server's disposition, its server issues are
 * shown, and any local issue that merely predicted a server finding (same
 * code) is dropped. Local-only findings (e.g. surrounding spaces in a
 * series ID) stay visible.
 */

export type RowKind = 'series' | 'episode';
export type RowStatus = 'error' | 'warning' | 'ready' | 'skipped';
export type FileState = 'matched' | 'missing' | 'ambiguous' | 'none';

export interface ValidationRow {
  id: string;
  kind: RowKind;
  /** CSV line(s) — display only. */
  lines: readonly number[];
  seriesId: string;
  episodeLabel: string;
  title: string;
  fileName: string | null;
  fileState: FileState;
  /** Matched path and size, or why there is no file. */
  fileDetail: string | null;
  rowRef: number | null;
  disposition: SeriesRowDisposition | EpisodeRowDisposition | null;
  serverChecked: boolean;
  issues: readonly ImportIssue[];
  status: RowStatus;
  /** Lower-cased text the search box matches against. */
  searchText: string;
}

interface ServerRow<TDisposition> {
  disposition: TDisposition;
  issues: RowIssueDto[];
}

export interface ServerClassification {
  seriesByRowRef: ReadonlyMap<number, ServerRow<SeriesRowDisposition>>;
  episodesByRowRef: ReadonlyMap<number, ServerRow<EpisodeRowDisposition>>;
}

export function toServerClassification(
  result: RegistrationResult,
): ServerClassification {
  return {
    seriesByRowRef: new Map(
      result.seriesItems.map((item) => [
        item.rowRef,
        { disposition: item.disposition, issues: item.issues },
      ]),
    ),
    episodesByRowRef: new Map(
      result.episodeItems.map((item) => [
        item.rowRef,
        { disposition: item.disposition, issues: item.issues },
      ]),
    ),
  };
}

const BYTES_FORMAT = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${BYTES_FORMAT.format(value)} ${units[unit]}`;
}

function fromServer(issue: RowIssueDto): ImportIssue {
  return {
    code: issue.code,
    severity: issue.severity,
    source: 'server',
    message: issue.message,
    field: issue.field,
    blocksRegistration: false,
  };
}

function mergeIssues(
  local: readonly ImportIssue[],
  server: readonly RowIssueDto[] | null,
): ImportIssue[] {
  if (server === null) return [...local];
  return [
    ...server.map(fromServer),
    ...local.filter((issue) => !SERVER_MIRRORED_CODES.has(issue.code)),
  ];
}

function statusOf(
  issues: readonly ImportIssue[],
  disposition: string | null,
): RowStatus {
  if (disposition === 'invalid') return 'error';
  if (disposition === 'skipped_exists') return 'skipped';
  if (issues.some((issue) => issue.severity === 'error')) return 'error';
  if (issues.some((issue) => issue.severity === 'warning')) return 'warning';
  return 'ready';
}

function searchTextOf(parts: readonly (string | null)[]): string {
  return parts
    .filter((part): part is string => part !== null && part !== '')
    .join(' ')
    .toLowerCase();
}

export function buildValidationRows<TFile extends LocalFileLike>(
  model: LocalImportModel<TFile>,
  server: ServerClassification | null,
): ValidationRow[] {
  const seriesRowRefs = new Map<number, number>();
  const episodeRowRefs = new Map<number, number>();
  for (const row of model.prepared?.seriesRows ?? []) {
    seriesRowRefs.set(row.sourceIndex, row.rowRef);
  }
  for (const row of model.prepared?.episodeRows ?? []) {
    episodeRowRefs.set(row.sourceIndex, row.rowRef);
  }

  const series = model.series.map((draft, index) =>
    seriesRow(draft, index, seriesRowRefs.get(index) ?? null, server),
  );
  const episodes = model.episodes.map((row, index) =>
    episodeRow(row, index, episodeRowRefs.get(index) ?? null, server),
  );
  return [...series, ...episodes];
}

function seriesRow(
  draft: CsvSeriesDraft,
  index: number,
  rowRef: number | null,
  server: ServerClassification | null,
): ValidationRow {
  const item = rowRef === null ? undefined : server?.seriesByRowRef.get(rowRef);
  const issues = mergeIssues(draft.issues, item?.issues ?? null);
  const disposition = item?.disposition ?? null;
  const title = draft.fields?.title ?? '';
  const poster = draft.fields?.posterFilename ?? null;
  return {
    id: `series:${index}`,
    kind: 'series',
    lines: draft.lines,
    seriesId: draft.seriesId,
    episodeLabel: '',
    title,
    fileName: poster,
    fileState: 'none',
    fileDetail: poster ? 'Poster (not uploaded in this step)' : null,
    rowRef,
    disposition,
    serverChecked: item !== undefined,
    issues,
    status: statusOf(issues, disposition),
    searchText: searchTextOf([draft.seriesId, title, poster]),
  };
}

function episodeRow<TFile extends LocalFileLike>(
  row: LocalEpisodeRow<TFile>,
  index: number,
  rowRef: number | null,
  server: ServerClassification | null,
): ValidationRow {
  const item =
    rowRef === null ? undefined : server?.episodesByRowRef.get(rowRef);
  const issues = mergeIssues(row.issues, item?.issues ?? null);
  const disposition = item?.disposition ?? null;
  const fields = row.draft.fields;
  const fileName =
    fields?.sourceFilename ?? (row.draft.display.videoFilename || null);
  const title = fields?.title ?? row.draft.display.title;
  return {
    id: `episode:${index}`,
    kind: 'episode',
    lines: [row.draft.line],
    seriesId: row.draft.seriesId,
    episodeLabel: fields
      ? String(fields.episodeNumber)
      : row.draft.display.episodeNumber,
    title,
    fileName,
    ...fileStateOf(row),
    rowRef,
    disposition,
    serverChecked: item !== undefined,
    issues,
    status: statusOf(issues, disposition),
    searchText: searchTextOf([row.draft.seriesId, title, fileName]),
  };
}

function fileStateOf<TFile extends LocalFileLike>(
  row: LocalEpisodeRow<TFile>,
): { fileState: FileState; fileDetail: string | null } {
  const match = row.match;
  if (!match) return { fileState: 'none', fileDetail: null };
  if (match.status === 'matched') {
    return {
      fileState: 'matched',
      fileDetail: `${displayPath(match.file)} · ${formatBytes(match.file.size)}`,
    };
  }
  if (match.status === 'ambiguous') {
    return { fileState: 'ambiguous', fileDetail: 'Several matching files' };
  }
  return { fileState: 'missing', fileDetail: 'Not selected' };
}

export type KindFilter = 'all' | RowKind;
export type StatusFilter = 'all' | RowStatus;

export interface RowFilters {
  kind: KindFilter;
  status: StatusFilter;
  search: string;
}

export const DEFAULT_ROW_FILTERS: RowFilters = {
  kind: 'all',
  status: 'all',
  search: '',
};

export function filterRows(
  rows: readonly ValidationRow[],
  filters: RowFilters,
): ValidationRow[] {
  const search = filters.search.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (filters.kind === 'all' || row.kind === filters.kind) &&
      (filters.status === 'all' || row.status === filters.status) &&
      (search === '' || row.searchText.includes(search)),
  );
}

export interface RowCounts {
  error: number;
  warning: number;
  ready: number;
  skipped: number;
}

export function countRowStatuses(rows: readonly ValidationRow[]): RowCounts {
  const counts: RowCounts = { error: 0, warning: 0, ready: 0, skipped: 0 };
  for (const row of rows) {
    counts[row.status] += 1;
  }
  return counts;
}
