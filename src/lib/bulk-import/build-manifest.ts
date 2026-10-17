import { FIELD_RANGE } from './contract';
import { formatCount } from './csv-fields';
import type {
  CsvEpisodeDraft,
  CsvSeriesDraft,
  ParsedManifestCsv,
} from './csv-manifest';
import {
  matchEpisodeFiles,
  type AmbiguityReason,
  type FileMatch,
  type FileMatchStats,
  type LocalFileLike,
} from './file-matching';
import { hasBlockingIssue, localIssue, type ImportIssue } from './issues';
import {
  canonicalEpisodeRows,
  canonicalJsonFromRows,
  canonicalSeriesRows,
  hashCanonicalJson,
  type CanonicalEpisodeTuple,
  type CanonicalRow,
  type CanonicalSeriesTuple,
  type Manifest,
  type ManifestEpisodeRow,
  type ManifestSeriesRow,
} from './manifest-hash';

/**
 * Parsed CSV + selected files → the local import model, and — only when no
 * blocking issue exists — the exact backend V1 manifest with its canonical
 * rows (`rowRef` = canonical position, never a CSV line).
 *
 * `sourceSizeBytes` is the MATCHED file's `File.size` (the browser-observed
 * size); a row without a matched file gets `null`, so the backend classifies
 * it `SOURCE_FILE_MISSING`. No size is ever invented.
 */

export interface LocalEpisodeRow<TFile extends LocalFileLike> {
  draft: CsvEpisodeDraft;
  /** `null` when the row's cells are invalid (nothing to match). */
  match: FileMatch<TFile> | null;
  sourceSizeBytes: number | null;
  issues: ImportIssue[];
}

export interface PreparedManifest {
  manifest: Manifest;
  /** `sourceIndex` indexes `LocalImportModel.series`. */
  seriesRows: CanonicalRow<CanonicalSeriesTuple>[];
  /** `sourceIndex` indexes `LocalImportModel.episodes`. */
  episodeRows: CanonicalRow<CanonicalEpisodeTuple>[];
  canonicalJson: string;
}

export interface LocalImportSummary {
  seriesCount: number;
  episodeCount: number;
  filesMatched: number;
  filesMissing: number;
  filesAmbiguous: number;
  errors: number;
  warnings: number;
  /** Errors that stop the batch from being sent to the server. */
  blockingErrors: number;
}

export interface LocalImportModel<TFile extends LocalFileLike> {
  fileIssues: ImportIssue[];
  series: CsvSeriesDraft[];
  episodes: LocalEpisodeRow<TFile>[];
  fileStats: FileMatchStats;
  summary: LocalImportSummary;
  /** `null` while any blocking issue exists. */
  prepared: PreparedManifest | null;
}

export function buildLocalImportModel<TFile extends LocalFileLike>(
  parsed: ParsedManifestCsv,
  files: readonly TFile[],
): LocalImportModel<TFile> {
  const requests = parsed.episodes.flatMap((draft) =>
    draft.fields
      ? [
          {
            key: draft.line,
            seriesId: draft.fields.seriesId,
            sourceFilename: draft.fields.sourceFilename,
          },
        ]
      : [],
  );
  const { matches, stats } = matchEpisodeFiles(requests, files);

  const episodes = parsed.episodes.map((draft) =>
    toLocalEpisode(
      draft,
      draft.fields ? (matches.get(draft.line) ?? null) : null,
    ),
  );
  const summary = summarize(parsed, episodes);
  const prepared =
    summary.blockingErrors === 0 && !hasBlockingIssue(parsed.fileIssues)
      ? prepareManifest(parsed.series, episodes)
      : null;

  return {
    fileIssues: parsed.fileIssues,
    series: parsed.series,
    episodes,
    fileStats: stats,
    summary,
    prepared,
  };
}

function toLocalEpisode<TFile extends LocalFileLike>(
  draft: CsvEpisodeDraft,
  match: FileMatch<TFile> | null,
): LocalEpisodeRow<TFile> {
  if (!match || !draft.fields) {
    return { draft, match, sourceSizeBytes: null, issues: draft.issues };
  }
  const prefix = `Line ${draft.line}: `;
  const filename = draft.fields.sourceFilename;

  if (match.status === 'missing') {
    const hint = match.inOtherSeriesFolders
      ? " A file with this name was found only in another series' folder."
      : '';
    return {
      draft,
      match,
      sourceSizeBytes: null,
      issues: [
        ...draft.issues,
        localIssue(
          'SOURCE_FILE_MISSING',
          'error',
          `${prefix}no selected file is named "${filename}".${hint} Episodes that already exist need no file.`,
          { field: 'video_filename', blocksRegistration: false },
        ),
      ],
    };
  }
  if (match.status === 'ambiguous') {
    return {
      draft,
      match,
      sourceSizeBytes: null,
      issues: [
        ...draft.issues,
        ambiguityIssue(
          prefix,
          draft.seriesId,
          filename,
          match.reason,
          match.candidates,
        ),
      ],
    };
  }

  const size = match.file.size;
  return {
    draft,
    match,
    sourceSizeBytes: size,
    issues: [
      ...draft.issues,
      ...sizeIssues(prefix, filename, size, draft.fields.declaredSizeBytes),
    ],
  };
}

function ambiguityIssue(
  prefix: string,
  seriesId: string,
  filename: string,
  reason: AmbiguityReason,
  candidates: readonly string[],
): ImportIssue {
  const listed = candidates.slice(0, 3).join(', ');
  const reasons: Record<AmbiguityReason, string> = {
    'several-in-series-folder': `several files named "${filename}" are in folder "${seriesId}" (${listed}).`,
    'several-with-name': `several selected files are named "${filename}" (${listed}) and none is in a folder named "${seriesId}".`,
    'name-used-by-several-series': `"${filename}" is used by more than one series, so the file cannot be assigned by name alone.`,
  };
  return localIssue(
    'SOURCE_FILE_AMBIGUOUS',
    'error',
    `${prefix}${reasons[reason]} Select a folder where each series' videos sit in a folder named after its series ID.`,
    { field: 'video_filename' },
  );
}

function sizeIssues(
  prefix: string,
  filename: string,
  size: number,
  declared: number | null,
): ImportIssue[] {
  const range = FIELD_RANGE.sourceSizeBytes;
  if (size < range.min) {
    return [
      localIssue(
        'SOURCE_FILE_EMPTY',
        'error',
        `${prefix}the selected "${filename}" is empty (0 bytes).`,
        { field: 'video_filename' },
      ),
    ];
  }
  if (size > range.max) {
    return [
      localIssue(
        'SOURCE_FILE_TOO_LARGE',
        'error',
        `${prefix}the selected "${filename}" is ${formatCount(size)} bytes; the upload limit is ${formatCount(range.max)} bytes.`,
        { field: 'video_filename' },
      ),
    ];
  }
  if (declared !== null && declared !== size) {
    return [
      localIssue(
        'SOURCE_SIZE_MISMATCH',
        'error',
        `${prefix}the selected "${filename}" is ${formatCount(size)} bytes, but video_size_bytes says ${formatCount(declared)}.`,
        { field: 'video_size_bytes', blocksRegistration: false },
      ),
    ];
  }
  return [];
}

function summarize<TFile extends LocalFileLike>(
  parsed: ParsedManifestCsv,
  episodes: readonly LocalEpisodeRow<TFile>[],
): LocalImportSummary {
  let errors = 0;
  let warnings = 0;
  let blockingErrors = 0;
  const tally = (issues: readonly ImportIssue[]) => {
    for (const issue of issues) {
      if (issue.severity === 'error') errors += 1;
      else warnings += 1;
      if (issue.blocksRegistration) blockingErrors += 1;
    }
  };
  tally(parsed.fileIssues);
  parsed.series.forEach((draft) => tally(draft.issues));
  episodes.forEach((row) => tally(row.issues));

  const byStatus = { matched: 0, missing: 0, ambiguous: 0 };
  for (const row of episodes) {
    if (row.match) byStatus[row.match.status] += 1;
  }

  return {
    seriesCount: parsed.series.length,
    episodeCount: episodes.length,
    filesMatched: byStatus.matched,
    filesMissing: byStatus.missing,
    filesAmbiguous: byStatus.ambiguous,
    errors,
    warnings,
    blockingErrors,
  };
}

function prepareManifest<TFile extends LocalFileLike>(
  series: readonly CsvSeriesDraft[],
  episodes: readonly LocalEpisodeRow<TFile>[],
): PreparedManifest | null {
  const seriesRows: ManifestSeriesRow[] = [];
  for (const draft of series) {
    if (!draft.fields) return null;
    seriesRows.push(draft.fields);
  }
  const episodeRows: ManifestEpisodeRow[] = [];
  for (const row of episodes) {
    if (!row.draft.fields) return null;
    episodeRows.push({
      ...row.draft.fields,
      sourceSizeBytes: row.sourceSizeBytes,
    });
  }

  const canonicalSeries = canonicalSeriesRows(seriesRows);
  const canonicalEpisodes = canonicalEpisodeRows(episodeRows);
  return {
    manifest: { series: seriesRows, episodes: episodeRows },
    seriesRows: canonicalSeries,
    episodeRows: canonicalEpisodes,
    canonicalJson: canonicalJsonFromRows(canonicalSeries, canonicalEpisodes),
  };
}

/** The batch identity the backend resumes on: `v1:<sha256>`. */
export function manifestHashOf(prepared: PreparedManifest): Promise<string> {
  return hashCanonicalJson(prepared.canonicalJson);
}
