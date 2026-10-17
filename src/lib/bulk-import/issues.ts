/**
 * Bulk-import findings as the admin UI shows them.
 *
 * Two sources, never confused:
 * - `local` — found in the browser before (or instead of) asking the server.
 *   UX assistance only. A local issue with `blocksRegistration` makes the
 *   manifest unrepresentable for the backend (a request-level 400, or no
 *   way to build the manifest at all), so nothing is sent until it is fixed.
 * - `server` — a backend row issue (`RowIssue` from the registration
 *   endpoints / `GET .../items`). Authoritative.
 *
 * Local issues that MIRROR a backend row-issue code (see
 * {@link SERVER_MIRRORED_CODES}) are dropped once the server has classified
 * the row, so the operator never sees the same finding twice and the
 * server's verdict always wins.
 */

export type IssueSeverity = 'error' | 'warning';
export type IssueSource = 'local' | 'server';

export interface ImportIssue {
  code: string;
  severity: IssueSeverity;
  source: IssueSource;
  /** Operator-facing detail (already readable). */
  message: string;
  field?: string;
  /** Local only: nothing is sent to the server while any such issue exists. */
  blocksRegistration: boolean;
}

/** Backend row-issue codes (`src/bulk-import/import-row-issues.ts`). */
export const SERVER_ROW_ISSUE_CODES = [
  'DUPLICATE_SERIES_IN_MANIFEST',
  'SERIES_ARCHIVED',
  'SERIES_TITLE_MISMATCH',
  'POSTER_SHARED',
  'DUPLICATE_EPISODE_IN_MANIFEST',
  'DUPLICATE_SOURCE_FILE_IN_SERIES',
  'SERIES_NOT_IMPORTABLE',
  'SERIES_NOT_REGISTERED',
  'EPISODE_TITLE_MISMATCH',
  'SOURCE_FILE_MISSING',
  'SOURCE_SIZE_MISMATCH',
  'SOURCE_FILE_TYPE_UNSUPPORTED',
] as const;

/** Local checks that predict a backend row issue with the SAME code. */
export const SERVER_MIRRORED_CODES: ReadonlySet<string> = new Set(
  SERVER_ROW_ISSUE_CODES,
);

/** Short, readable label per code; the original code is always shown too. */
const ISSUE_LABELS: Readonly<Record<string, string>> = {
  // Backend row issues.
  DUPLICATE_SERIES_IN_MANIFEST: 'Series listed more than once',
  SERIES_ARCHIVED: 'Series is archived',
  SERIES_TITLE_MISMATCH: 'Existing series has a different title',
  POSTER_SHARED: 'Poster file shared by several series',
  DUPLICATE_EPISODE_IN_MANIFEST: 'Episode listed more than once',
  DUPLICATE_SOURCE_FILE_IN_SERIES: 'Video file used twice in this series',
  SERIES_NOT_IMPORTABLE: 'Series row is invalid',
  SERIES_NOT_REGISTERED: 'Series not found',
  EPISODE_TITLE_MISMATCH: 'Existing episode has a different title',
  SOURCE_FILE_MISSING: 'Video file not selected',
  SOURCE_SIZE_MISMATCH: 'Video file size differs from the CSV',
  SOURCE_FILE_TYPE_UNSUPPORTED: 'Unsupported video type',
  // Local CSV / file checks.
  CSV_UNREADABLE: 'CSV could not be read',
  CSV_TOO_LARGE: 'CSV file too large',
  CSV_MALFORMED: 'Malformed CSV',
  CSV_EMPTY: 'CSV has no rows',
  CSV_HEADER_DUPLICATE: 'Duplicate column',
  CSV_COLUMN_MISSING: 'Required column missing',
  CSV_COLUMN_UNKNOWN: 'Unknown column ignored',
  ROW_COLUMN_COUNT: 'Wrong number of columns',
  ROW_NO_DETAILS: 'Row ignored',
  FIELD_REQUIRED: 'Required value missing',
  FIELD_TOO_LONG: 'Value too long',
  FIELD_INVALID_INTEGER: 'Not a whole number',
  FIELD_OUT_OF_RANGE: 'Number out of range',
  FIELD_INVALID_BOOLEAN: 'Not true/false',
  FIELD_INVALID_CHOICE: 'Value not allowed',
  FILENAME_UNSAFE: 'File name not allowed',
  POSTER_SIZE_WITHOUT_FILENAME: 'Poster size without poster file',
  SERIES_ID_WHITESPACE: 'Series ID has surrounding spaces',
  SERIES_FIELD_CONFLICT: 'Conflicting series details',
  SERIES_TITLE_REQUIRED: 'Series title missing',
  SERIES_DETAILS_ABSENT: 'Series must already exist',
  MANIFEST_NO_EPISODES: 'No episodes',
  MANIFEST_TOO_MANY_SERIES: 'Too many series',
  MANIFEST_TOO_MANY_EPISODES: 'Too many episodes',
  SOURCE_FILE_AMBIGUOUS: 'Several matching files',
  SOURCE_FILE_EMPTY: 'Video file is empty',
  SOURCE_FILE_TOO_LARGE: 'Video file too large',
};

export function issueLabel(code: string): string {
  return ISSUE_LABELS[code] ?? 'Issue';
}

export function localIssue(
  code: string,
  severity: IssueSeverity,
  message: string,
  options: { field?: string; blocksRegistration?: boolean } = {},
): ImportIssue {
  return {
    code,
    severity,
    source: 'local',
    message,
    field: options.field,
    blocksRegistration: options.blocksRegistration ?? severity === 'error',
  };
}

export function hasBlockingIssue(issues: readonly ImportIssue[]): boolean {
  return issues.some((issue) => issue.blocksRegistration);
}
