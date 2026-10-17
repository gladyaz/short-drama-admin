import { CSV_COLUMN_NAMES } from '../lib/bulk-import/csv-template';
import type { LocalFileLike } from '../lib/bulk-import/file-matching';

/**
 * Shared bulk-import test fixtures: CSV builders and metadata-only file
 * stand-ins. A {@link metadataOnlyFile} THROWS if anything reads its
 * contents, so a test that passes with it proves no video bytes were read.
 */

export type CsvRow = Partial<Record<(typeof CSV_COLUMN_NAMES)[number], string>>;

function cell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** A full-header CSV (template column order) with the given rows. */
export function csvOf(rows: readonly CsvRow[], lineEnding = '\r\n'): string {
  const lines = [
    CSV_COLUMN_NAMES.join(','),
    ...rows.map((row) =>
      CSV_COLUMN_NAMES.map((column) => cell(row[column] ?? '')).join(','),
    ),
  ];
  return `${lines.join(lineEnding)}${lineEnding}`;
}

/** Valid episode-row defaults; override per test. */
export function episodeRow(overrides: CsvRow = {}): CsvRow {
  return {
    series_id: 'LOVE001',
    episode_number: '1',
    episode_title: 'Episode 1',
    caption: 'A caption.',
    channel_name: 'Red Panda Drama',
    category: 'romance',
    source_language: 'zh',
    has_embedded_indonesian_subtitle: 'true',
    video_filename: 'LOVE001_EP01.mp4',
    ...overrides,
  };
}

/**
 * The backend golden manifest (`manifest-hash.spec.ts`) written as the V1
 * CSV: series details on LOVE001's first row, a series-only row for
 * series-104, and the second episode row inheriting LOVE001's details.
 * Rows are deliberately NOT in canonical order.
 */
export const GOLDEN_CSV_ROWS: readonly CsvRow[] = [
  {
    series_id: 'LOVE001',
    series_title: 'Cinta di Ujung Senja',
    series_sort_order: '1',
    poster_filename: 'love001-poster.jpg',
    poster_size_bytes: '245760',
    episode_number: '2',
    episode_title: 'Kafe di Ujung Jalan',
    caption: 'Pertemuan kedua di café.',
    channel_name: 'Red Panda Drama',
    category: 'romance',
    source_language: 'zh',
    has_embedded_indonesian_subtitle: 'true',
    content_kind: 'drama',
    video_filename: 'LOVE001_EP02.mp4',
    video_size_bytes: '98765432',
  },
  {
    series_id: 'LOVE001',
    episode_number: '1',
    episode_title: 'Pertemuan Pertama',
    caption: 'Awal dari segalanya.',
    channel_name: 'Red Panda Drama',
    category: 'romance',
    source_language: 'zh',
    has_embedded_indonesian_subtitle: 'TRUE',
    video_filename: 'LOVE001_EP01.mp4',
  },
  {
    series_id: 'series-104',
    series_title: 'Malapetaka Datang: Benteng Bergerakku',
  },
];

export const GOLDEN_HASH =
  'v1:13284bfd405b1f305ea1e099bffba9a359c76caff5886184ee051605492854ba';

export const GOLDEN_FILE_SIZES: Readonly<Record<string, number>> = {
  'LOVE001_EP01.mp4': 104857600,
  'LOVE001_EP02.mp4': 98765432,
};

const METADATA_KEYS = new Set([
  'name',
  'size',
  'lastModified',
  'webkitRelativePath',
  'type',
]);

/**
 * A file stand-in exposing ONLY metadata. Reading anything else (contents,
 * slices, streams) throws, so it doubles as a "no bytes read" probe.
 */
export function metadataOnlyFile(
  name: string,
  size: number,
  webkitRelativePath = '',
): LocalFileLike {
  const metadata: Record<string, unknown> = {
    name,
    size,
    lastModified: 0,
    webkitRelativePath,
    type: 'video/mp4',
  };
  return new Proxy(metadata, {
    get(target, property) {
      if (typeof property === 'string' && METADATA_KEYS.has(property)) {
        return target[property];
      }
      if (typeof property === 'symbol' || property === 'then') {
        return undefined;
      }
      throw new Error(`file content accessed: ${property}`);
    },
  }) as unknown as LocalFileLike;
}

/** A real (tiny) `File` with an optional folder path, for UI tests. */
export function browserFile(
  name: string,
  webkitRelativePath = '',
  content = 'x',
): File {
  const file = new File([content], name, { type: 'video/mp4' });
  if (webkitRelativePath) {
    Object.defineProperty(file, 'webkitRelativePath', {
      value: webkitRelativePath,
    });
  }
  return file;
}
