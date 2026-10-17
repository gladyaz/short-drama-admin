/**
 * The V1 bulk-import CSV: ONE sheet, one row per EPISODE.
 *
 * Series details ride along on episode rows: the `series_*` / `poster_*`
 * columns may be filled on any (or every) row of a series and are merged per
 * `series_id` — fill them once, on the first episode, and leave them blank
 * below. Values that ARE repeated must agree, or the rows are rejected
 * locally (there is no "last one wins"). A series whose rows never give a
 * `series_title` is not part of the manifest's series sheet: its episodes
 * must target a series that already exists.
 *
 * A row whose episode columns are all blank is a SERIES-ONLY row (a series
 * with no episodes in this import). Both kinds map 1:1 onto the backend's V1
 * manifest (`ManifestSeriesRow` / `ManifestEpisodeRow`), so any manifest the
 * backend accepts can be written as this CSV and back again.
 *
 * Column → backend field:
 *   series_id                        → seriesId (both sheets; verbatim)
 *   series_title                     → series.title
 *   series_sort_order                → series.sortOrder
 *   poster_filename                  → series.posterFilename
 *   poster_size_bytes                → series.posterSizeBytes
 *   episode_number                   → episode.episodeNumber
 *   episode_title                    → episode.title
 *   caption                          → episode.caption
 *   channel_name                     → episode.channelName
 *   category                         → episode.category
 *   source_language                  → episode.sourceLanguage
 *   has_embedded_indonesian_subtitle → episode.hasEmbeddedIndonesianSubtitle
 *   content_kind                     → episode.contentKind
 *   video_filename                   → episode.sourceFilename
 *   video_size_bytes                 → episode.declaredSizeBytes
 * `episode.sourceSizeBytes` is NEVER read from the CSV: it is the size of the
 * browser-selected file matched to `video_filename`.
 */

export const CSV_COLUMN_NAMES = [
  'series_id',
  'series_title',
  'series_sort_order',
  'poster_filename',
  'poster_size_bytes',
  'episode_number',
  'episode_title',
  'caption',
  'channel_name',
  'category',
  'source_language',
  'has_embedded_indonesian_subtitle',
  'content_kind',
  'video_filename',
  'video_size_bytes',
] as const;

export type CsvColumnName = (typeof CSV_COLUMN_NAMES)[number];

export const SERIES_DETAIL_COLUMNS = [
  'series_title',
  'series_sort_order',
  'poster_filename',
  'poster_size_bytes',
] as const satisfies readonly CsvColumnName[];

export const EPISODE_COLUMNS = [
  'episode_number',
  'episode_title',
  'caption',
  'channel_name',
  'category',
  'source_language',
  'has_embedded_indonesian_subtitle',
  'content_kind',
  'video_filename',
  'video_size_bytes',
] as const satisfies readonly CsvColumnName[];

/** Headers that must be present (a value may still be blank, per row kind). */
export const REQUIRED_HEADERS: readonly CsvColumnName[] = [
  'series_id',
  'episode_number',
  'episode_title',
  'caption',
  'channel_name',
  'category',
  'source_language',
  'has_embedded_indonesian_subtitle',
  'video_filename',
];

/** Operator-facing column guide, rendered next to the template download. */
export const CSV_COLUMN_GUIDE: readonly {
  name: CsvColumnName;
  description: string;
}[] = [
  {
    name: 'series_id',
    description: 'Series ID, used exactly as written (case and spaces count).',
  },
  {
    name: 'series_title',
    description:
      'Fill once per series. Leave blank on every row to add episodes to an existing series.',
  },
  {
    name: 'series_sort_order',
    description: 'Optional whole number, 0 or more.',
  },
  {
    name: 'poster_filename',
    description: 'Optional poster file name (posters are not uploaded yet).',
  },
  {
    name: 'poster_size_bytes',
    description: 'Optional poster size in bytes (10 MiB max).',
  },
  {
    name: 'episode_number',
    description: 'Whole number, 1 or more, unique within the series.',
  },
  { name: 'episode_title', description: 'Up to 200 characters.' },
  { name: 'caption', description: 'Up to 2,000 characters.' },
  { name: 'channel_name', description: 'Up to 200 characters.' },
  {
    name: 'category',
    description: 'One of: action, comedy, drama, romance (lowercase).',
  },
  {
    name: 'source_language',
    description: 'Original language code, up to 20 characters (e.g. zh, id).',
  },
  { name: 'has_embedded_indonesian_subtitle', description: 'true or false.' },
  {
    name: 'content_kind',
    description: 'Optional: drama (default) or qa_fixture.',
  },
  {
    name: 'video_filename',
    description: 'The .mp4 file name only, no folders. Case-sensitive.',
  },
  {
    name: 'video_size_bytes',
    description:
      'Optional expected size in bytes, checked against the selected file.',
  },
];

const TEMPLATE_EXAMPLE_ROWS: readonly (readonly string[])[] = [
  [
    'LOVE001',
    'Cinta di Ujung Senja',
    '1',
    'LOVE001_poster.jpg',
    '',
    '1',
    'Pertemuan Pertama',
    'Awal dari segalanya.',
    'Red Panda Drama',
    'romance',
    'zh',
    'true',
    '',
    'LOVE001_EP01.mp4',
    '',
  ],
  [
    'LOVE001',
    '',
    '',
    '',
    '',
    '2',
    'Kafe di Ujung Jalan',
    'Pertemuan kedua, di kafe.',
    'Red Panda Drama',
    'romance',
    'zh',
    'true',
    '',
    'LOVE001_EP02.mp4',
    '',
  ],
];

export const CSV_TEMPLATE_FILENAME = 'red-panda-bulk-import-template.csv';

/** Quotes a value only when CSV requires it (comma, quote or line break). */
function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The template text: header plus two example rows, CRLF line endings. */
export function buildCsvTemplate(): string {
  return `${[CSV_COLUMN_NAMES, ...TEMPLATE_EXAMPLE_ROWS]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')}\r\n`;
}

/**
 * Downloads the template. A UTF-8 byte-order mark is prepended so Excel opens
 * non-ASCII titles correctly; the importer ignores it.
 */
export function downloadCsvTemplate(): void {
  const blob = new Blob(['﻿', buildCsvTemplate()], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = CSV_TEMPLATE_FILENAME;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
