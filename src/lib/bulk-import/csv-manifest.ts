import {
  CONTENT_KINDS,
  FIELD_LENGTH,
  FIELD_RANGE,
  isSupportedSourceFilename,
  MAX_IMPORT_EPISODE_COUNT,
  MAX_IMPORT_SERIES_COUNT,
  VIDEO_CATEGORIES,
  validatorLength,
} from './contract';
import { createCellReader, formatCount, type CellReader } from './csv-fields';
import { parseCsv, type CsvRecord } from './csv-parse';
import {
  CSV_COLUMN_NAMES,
  EPISODE_COLUMNS,
  REQUIRED_HEADERS,
  SERIES_DETAIL_COLUMNS,
} from './csv-template';
import { localIssue, type ImportIssue } from './issues';
import type { ManifestEpisodeRow, ManifestSeriesRow } from './manifest-hash';

/**
 * CSV text → the backend V1 manifest's rows, BEFORE file matching.
 *
 * Parsed CSV rows are kept separate from manifest rows: every draft keeps its
 * CSV line(s) for display, and carries `fields` (exactly the backend manifest
 * row's shape, already normalized) only when every cell is valid. Nothing
 * here is sent anywhere; see `build-manifest.ts` for the final manifest.
 */

/** Episode manifest fields known from the CSV alone (no file size yet). */
export type EpisodeCsvFields = Omit<
  ManifestEpisodeRow,
  'sourceSizeBytes' | 'contentKind' | 'declaredSizeBytes'
> & { contentKind: string | null; declaredSizeBytes: number | null };

export type SeriesCsvFields = Required<ManifestSeriesRow>;

export interface CsvEpisodeDraft {
  /** 1-based CSV line of the row — display only, never a rowRef. */
  line: number;
  /** The `series_id` cell, verbatim. */
  seriesId: string;
  /** Raw cells for display, even when invalid. */
  display: { episodeNumber: string; title: string; videoFilename: string };
  /** `null` when any cell is invalid. */
  fields: EpisodeCsvFields | null;
  issues: ImportIssue[];
}

export interface CsvSeriesDraft {
  seriesId: string;
  /** CSV lines that carried series details. */
  lines: number[];
  /** `null` when the merged details are invalid or conflicting. */
  fields: SeriesCsvFields | null;
  issues: ImportIssue[];
}

export interface ParsedManifestCsv {
  /** CSV-level findings (header, malformed text, counts, ignored rows). */
  fileIssues: ImportIssue[];
  series: CsvSeriesDraft[];
  episodes: CsvEpisodeDraft[];
}

interface SeriesContribution {
  line: number;
  values: SeriesCsvFields | null;
  hasTitle: boolean;
  issues: readonly ImportIssue[];
}

export function parseManifestCsv(text: string): ParsedManifestCsv {
  const parsed = parseCsv(text);
  if (!parsed.ok) {
    return {
      fileIssues: [localIssue('CSV_MALFORMED', 'error', parsed.error.message)],
      series: [],
      episodes: [],
    };
  }

  const [headerRecord, ...dataRecords] = parsed.records;
  if (!headerRecord || dataRecords.length === 0) {
    return {
      fileIssues: [
        localIssue(
          'CSV_EMPTY',
          'error',
          'The CSV has no data rows. Start from the template.',
        ),
      ],
      series: [],
      episodes: [],
    };
  }

  const header = readHeader(headerRecord);
  if (header.issues.some((issue) => issue.blocksRegistration)) {
    return { fileIssues: header.issues, series: [], episodes: [] };
  }

  return readRows(dataRecords, header.columns, header.issues);
}

function readHeader(record: CsvRecord): {
  columns: string[];
  issues: ImportIssue[];
} {
  const columns = record.fields.map((name) => name.trim().toLowerCase());
  const issues: ImportIssue[] = [];
  const known = new Set<string>(CSV_COLUMN_NAMES);
  const seen = new Set<string>();

  for (const column of columns) {
    if (seen.has(column)) {
      issues.push(
        localIssue(
          'CSV_HEADER_DUPLICATE',
          'error',
          `Column "${column}" appears more than once in the header.`,
        ),
      );
    }
    seen.add(column);
    if (!known.has(column)) {
      issues.push(
        localIssue(
          'CSV_COLUMN_UNKNOWN',
          'warning',
          `Column "${column || '(blank)'}" is not part of the template and is ignored.`,
        ),
      );
    }
  }
  for (const required of REQUIRED_HEADERS) {
    if (!seen.has(required)) {
      issues.push(
        localIssue(
          'CSV_COLUMN_MISSING',
          'error',
          `Required column "${required}" is missing from the header.`,
        ),
      );
    }
  }

  return { columns, issues };
}

function readRows(
  records: readonly CsvRecord[],
  columns: readonly string[],
  headerIssues: readonly ImportIssue[],
): ParsedManifestCsv {
  const fileIssues: ImportIssue[] = [...headerIssues];
  const episodes: CsvEpisodeDraft[] = [];
  const contributions = new Map<string, SeriesContribution[]>();

  for (const record of records) {
    const prefix = `Line ${record.line}: `;
    if (record.fields.length !== columns.length) {
      episodes.push(columnCountDraft(record, columns.length, prefix));
      continue;
    }

    const cells = new Map<string, string>();
    columns.forEach((column, index) => {
      cells.set(column, record.fields[index] ?? '');
    });
    const reader = createCellReader(cells, prefix);
    const seriesId = reader.raw('series_id');
    const hasEpisode = EPISODE_COLUMNS.some(
      (column) => !reader.isBlank(column),
    );
    const hasSeries = SERIES_DETAIL_COLUMNS.some(
      (column) => !reader.isBlank(column),
    );

    if (!hasEpisode && !hasSeries) {
      fileIssues.push(
        localIssue(
          'ROW_NO_DETAILS',
          'warning',
          `${prefix}the row has a series ID but no series or episode details, so it is ignored.`,
        ),
      );
      continue;
    }

    const seriesIdIssues = checkSeriesId(seriesId, prefix);
    const seriesIdUsable = !seriesIdIssues.some(
      (issue) => issue.blocksRegistration,
    );
    if (hasSeries && seriesIdUsable) {
      const list = contributions.get(seriesId) ?? [];
      contributions.set(seriesId, [
        ...list,
        readSeriesCells(reader, record.line, prefix),
      ]);
    } else if (hasSeries && !hasEpisode) {
      fileIssues.push(...seriesIdIssues);
    }
    if (hasEpisode) {
      episodes.push(readEpisode(reader, record.line, seriesId, seriesIdIssues));
    }
  }

  const series = [...contributions.entries()].map(([seriesId, list]) =>
    mergeSeries(seriesId, list),
  );
  const withDuplicates = addDuplicateEpisodeIssues(episodes);
  const withAbsentSeries = addAbsentSeriesWarnings(withDuplicates, series);
  fileIssues.push(...countIssues(series.length, withAbsentSeries.length));

  return { fileIssues, series, episodes: withAbsentSeries };
}

function columnCountDraft(
  record: CsvRecord,
  expected: number,
  prefix: string,
): CsvEpisodeDraft {
  return {
    line: record.line,
    seriesId: record.fields[0] ?? '',
    display: { episodeNumber: '', title: '', videoFilename: '' },
    fields: null,
    issues: [
      localIssue(
        'ROW_COLUMN_COUNT',
        'error',
        `${prefix}expected ${expected} columns but found ${record.fields.length}. Check for a missing or extra comma.`,
      ),
    ],
  };
}

/**
 * `seriesId` is an identifier taken VERBATIM (backend `@Length(1, 200)`, no
 * normalization). Surrounding spaces are legal but almost never intended, so
 * they are a warning — never silently trimmed.
 */
function checkSeriesId(seriesId: string, prefix: string): ImportIssue[] {
  if (seriesId.trim() === '') {
    return [
      localIssue('FIELD_REQUIRED', 'error', `${prefix}series_id is required.`, {
        field: 'series_id',
      }),
    ];
  }
  if (validatorLength(seriesId) > FIELD_LENGTH.seriesId.max) {
    return [
      localIssue(
        'FIELD_TOO_LONG',
        'error',
        `${prefix}series_id is longer than ${FIELD_LENGTH.seriesId.max} characters.`,
        { field: 'series_id' },
      ),
    ];
  }
  if (seriesId !== seriesId.trim()) {
    return [
      localIssue(
        'SERIES_ID_WHITESPACE',
        'warning',
        `${prefix}series_id "${seriesId}" starts or ends with spaces. It is used exactly as written, spaces included.`,
        { field: 'series_id' },
      ),
    ];
  }
  return [];
}

function readSeriesCells(
  reader: CellReader,
  line: number,
  prefix: string,
): SeriesContribution {
  const local = createCellReader(
    new Map(
      SERIES_DETAIL_COLUMNS.map((column) => [column, reader.raw(column)]),
    ),
    prefix,
  );
  const title = local.isBlank('series_title')
    ? null
    : local.requiredText('series_title', FIELD_LENGTH.seriesTitle);
  const sortOrder = local.optionalInteger(
    'series_sort_order',
    FIELD_RANGE.sortOrder,
  );
  const posterFilename = local.optionalFilename('poster_filename');
  const posterSizeBytes = local.optionalInteger(
    'poster_size_bytes',
    FIELD_RANGE.posterSizeBytes,
  );

  return {
    line,
    hasTitle: title !== null,
    issues: local.issues,
    values: local.hasError()
      ? null
      : {
          seriesId: '',
          title: title ?? '',
          sortOrder,
          posterFilename,
          posterSizeBytes,
        },
  };
}

function readEpisode(
  reader: CellReader,
  line: number,
  seriesId: string,
  seriesIdIssues: readonly ImportIssue[],
): CsvEpisodeDraft {
  const episodeNumber = reader.requiredInteger(
    'episode_number',
    FIELD_RANGE.episodeNumber,
  );
  const title = reader.requiredText('episode_title', FIELD_LENGTH.episodeTitle);
  const caption = reader.requiredText('caption', FIELD_LENGTH.caption);
  const channelName = reader.requiredText(
    'channel_name',
    FIELD_LENGTH.channelName,
  );
  const category = reader.requiredChoice('category', VIDEO_CATEGORIES);
  const sourceLanguage = reader.requiredText(
    'source_language',
    FIELD_LENGTH.sourceLanguage,
  );
  const hasSubtitle = reader.requiredBoolean(
    'has_embedded_indonesian_subtitle',
  );
  const contentKind = reader.optionalChoice('content_kind', CONTENT_KINDS);
  const sourceFilename = reader.requiredFilename('video_filename');
  const declaredSizeBytes = reader.optionalInteger(
    'video_size_bytes',
    FIELD_RANGE.declaredSizeBytes,
  );

  const issues = [...seriesIdIssues, ...reader.issues];
  const valid =
    !reader.hasError() &&
    !seriesIdIssues.some((issue) => issue.blocksRegistration);
  const fields: EpisodeCsvFields | null =
    valid &&
    episodeNumber !== null &&
    title !== null &&
    caption !== null &&
    channelName !== null &&
    category !== null &&
    sourceLanguage !== null &&
    hasSubtitle !== null &&
    sourceFilename !== null
      ? {
          seriesId,
          episodeNumber,
          title,
          caption,
          channelName,
          category,
          sourceLanguage,
          hasEmbeddedIndonesianSubtitle: hasSubtitle,
          contentKind,
          sourceFilename,
          declaredSizeBytes,
        }
      : null;

  if (fields && !isSupportedSourceFilename(fields.sourceFilename)) {
    // Mirrors the backend's SOURCE_FILE_TYPE_UNSUPPORTED row issue. The
    // server applies it only to NEW episodes, so it does not block sending.
    issues.push(
      localIssue(
        'SOURCE_FILE_TYPE_UNSUPPORTED',
        'error',
        `Line ${line}: "${fields.sourceFilename}" is not a supported video type (supported: .mp4).`,
        { field: 'video_filename', blocksRegistration: false },
      ),
    );
  }

  return {
    line,
    seriesId,
    display: {
      episodeNumber: reader.raw('episode_number').trim(),
      title: reader.raw('episode_title').trim(),
      videoFilename: reader.raw('video_filename').trim(),
    },
    fields,
    issues,
  };
}

const SERIES_MERGED_FIELDS = [
  ['title', 'series_title'],
  ['sortOrder', 'series_sort_order'],
  ['posterFilename', 'poster_filename'],
  ['posterSizeBytes', 'poster_size_bytes'],
] as const;

type MergedValue = string | number | null;

/**
 * Merges one series' detail cells across its rows, field by field: a blank
 * cell defers to the other rows; two filled cells must agree exactly (after
 * the same normalization the backend applies) — never "last one wins".
 */
function mergeSeries(
  seriesId: string,
  contributions: readonly SeriesContribution[],
): CsvSeriesDraft {
  const lines = contributions.map((contribution) => contribution.line);
  const cellIssues = contributions.flatMap(
    (contribution) => contribution.issues,
  );
  const usable = contributions.flatMap((contribution) =>
    contribution.values ? [contribution.values] : [],
  );
  if (usable.length !== contributions.length) {
    return { seriesId, lines, fields: null, issues: cellIssues };
  }

  const picked = new Map<string, MergedValue>();
  const conflicts: string[] = [];
  for (const [key, column] of SERIES_MERGED_FIELDS) {
    const distinct = [
      ...new Set<MergedValue>(
        usable
          .map((values) => values[key])
          .filter((value) => value !== null && value !== ''),
      ),
    ];
    if (distinct.length > 1) {
      conflicts.push(column);
    }
    picked.set(key, distinct[0] ?? null);
  }
  const merged: SeriesCsvFields = {
    seriesId,
    title: (picked.get('title') as string | null) ?? '',
    sortOrder: picked.get('sortOrder') as number | null,
    posterFilename: picked.get('posterFilename') as string | null,
    posterSizeBytes: picked.get('posterSizeBytes') as number | null,
  };

  const issues = [
    ...cellIssues,
    ...seriesMergeIssues(seriesId, lines, merged, conflicts, contributions),
  ];
  const valid = !issues.some((issue) => issue.blocksRegistration);
  return { seriesId, lines, fields: valid ? merged : null, issues };
}

function seriesMergeIssues(
  seriesId: string,
  lines: readonly number[],
  merged: SeriesCsvFields,
  conflicts: readonly string[],
  contributions: readonly SeriesContribution[],
): ImportIssue[] {
  const issues: ImportIssue[] = [];
  const linesLabel = lines.join(', ');
  if (conflicts.length > 0) {
    issues.push(
      localIssue(
        'SERIES_FIELD_CONFLICT',
        'error',
        `Series "${seriesId}" has different ${conflicts.join(', ')} values on lines ${linesLabel}. Fill series details once, or repeat them exactly.`,
      ),
    );
  }
  if (!contributions.some((contribution) => contribution.hasTitle)) {
    issues.push(
      localIssue(
        'SERIES_TITLE_REQUIRED',
        'error',
        `Series "${seriesId}" has series details on lines ${linesLabel} but no series_title.`,
        { field: 'series_title' },
      ),
    );
  }
  if (merged.posterSizeBytes !== null && merged.posterFilename === null) {
    issues.push(
      localIssue(
        'POSTER_SIZE_WITHOUT_FILENAME',
        'error',
        `Series "${seriesId}" gives poster_size_bytes without a poster_filename.`,
        { field: 'poster_filename' },
      ),
    );
  }
  return issues;
}

/**
 * Local mirrors of the backend's DUPLICATE_EPISODE_IN_MANIFEST and
 * DUPLICATE_SOURCE_FILE_IN_SERIES (same keys: `(seriesId, episodeNumber)`
 * and `(seriesId, sourceFilename)`, case-sensitive). They do not block
 * sending: the backend classifies them as row issues, authoritatively.
 */
function addDuplicateEpisodeIssues(
  episodes: readonly CsvEpisodeDraft[],
): CsvEpisodeDraft[] {
  const episodeKey = (fields: EpisodeCsvFields) =>
    JSON.stringify([fields.seriesId, fields.episodeNumber]);
  const fileKey = (fields: EpisodeCsvFields) =>
    JSON.stringify([fields.seriesId, fields.sourceFilename]);
  const byEpisode = groupLines(episodes, episodeKey);
  const byFile = groupLines(episodes, fileKey);

  return episodes.map((draft) => {
    const fields = draft.fields;
    if (!fields) return draft;
    const added: ImportIssue[] = [];
    const sameEpisode = byEpisode.get(episodeKey(fields)) ?? [];
    if (sameEpisode.length > 1) {
      added.push(
        localIssue(
          'DUPLICATE_EPISODE_IN_MANIFEST',
          'error',
          `Episode ${fields.episodeNumber} of series "${fields.seriesId}" is on lines ${sameEpisode.join(', ')}.`,
          { field: 'episode_number', blocksRegistration: false },
        ),
      );
    }
    const sameFile = byFile.get(fileKey(fields)) ?? [];
    if (sameFile.length > 1) {
      added.push(
        localIssue(
          'DUPLICATE_SOURCE_FILE_IN_SERIES',
          'error',
          `"${fields.sourceFilename}" is used by several episodes of series "${fields.seriesId}" (lines ${sameFile.join(', ')}).`,
          { field: 'video_filename', blocksRegistration: false },
        ),
      );
    }
    return added.length === 0
      ? draft
      : { ...draft, issues: [...draft.issues, ...added] };
  });
}

function groupLines(
  episodes: readonly CsvEpisodeDraft[],
  keyOf: (fields: EpisodeCsvFields) => string,
): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  for (const draft of episodes) {
    if (!draft.fields) continue;
    const key = keyOf(draft.fields);
    const lines = groups.get(key);
    if (lines) {
      lines.push(draft.line);
    } else {
      groups.set(key, [draft.line]);
    }
  }
  return groups;
}

/**
 * Episodes whose series has no details in this CSV can only target a series
 * that already exists — the server decides (`SERIES_NOT_REGISTERED`). One
 * warning per such series, on its first row, so a large re-import into
 * existing series stays readable.
 */
function addAbsentSeriesWarnings(
  episodes: readonly CsvEpisodeDraft[],
  series: readonly CsvSeriesDraft[],
): CsvEpisodeDraft[] {
  const described = new Set(series.map((draft) => draft.seriesId));
  const warned = new Set<string>();
  return episodes.map((draft) => {
    if (
      !draft.fields ||
      described.has(draft.seriesId) ||
      warned.has(draft.seriesId)
    ) {
      return draft;
    }
    warned.add(draft.seriesId);
    return {
      ...draft,
      issues: [
        ...draft.issues,
        localIssue(
          'SERIES_DETAILS_ABSENT',
          'warning',
          `Line ${draft.line}: series "${draft.seriesId}" has no series_title in this CSV, so it must already exist.`,
          { field: 'series_title' },
        ),
      ],
    };
  });
}

function countIssues(seriesCount: number, episodeCount: number): ImportIssue[] {
  const issues: ImportIssue[] = [];
  if (episodeCount === 0) {
    issues.push(
      localIssue(
        'MANIFEST_NO_EPISODES',
        'error',
        'The CSV has no episode rows. An import needs at least one episode.',
      ),
    );
  }
  if (episodeCount > MAX_IMPORT_EPISODE_COUNT) {
    issues.push(
      localIssue(
        'MANIFEST_TOO_MANY_EPISODES',
        'error',
        `The CSV has ${formatCount(episodeCount)} episode rows; one import allows at most ${formatCount(MAX_IMPORT_EPISODE_COUNT)}. Split it into several CSVs.`,
      ),
    );
  }
  if (seriesCount > MAX_IMPORT_SERIES_COUNT) {
    issues.push(
      localIssue(
        'MANIFEST_TOO_MANY_SERIES',
        'error',
        `The CSV describes ${formatCount(seriesCount)} series; one import allows at most ${formatCount(MAX_IMPORT_SERIES_COUNT)}.`,
      ),
    );
  }
  return issues;
}
