/**
 * The V1 manifest identity — a faithful port of the backend's
 * `src/bulk-import/manifest-hash.ts` (Slice 2B-3). It is a cross-repository
 * contract pinned by the backend's golden vector, reproduced in
 * `manifest-hash.test.ts`; every rule below must stay byte-for-byte equal:
 *
 *   manifestHash  = "v1:" + lowercase-hex( SHA-256( UTF-8( canonicalJson ) ) )
 *   canonicalJson = JSON.stringify({ series: [tuple...], episodes: [tuple...] })
 *
 * - Rows become fixed-position tuples, so key order / extra keys never matter.
 * - `seriesId` is an identifier and is taken VERBATIM (no NFC, no trim).
 * - Every other string: Unicode NFC, then `String.prototype.trim`.
 * - Filenames: NFC, then basename (last `/`- or `\`-segment), then trim;
 *   case-sensitive.
 * - Optional values are `null` when absent; numbers must be safe integers.
 * - Tuples sort element by element: `null`, then numbers, then booleans
 *   (`false` first), then strings by UTF-16 code unit (`<`, never
 *   `localeCompare`). A row's canonical position is its `rowRef`.
 * - Exact-duplicate rows are NEVER collapsed.
 *
 * The only difference from the backend is the digest primitive: the browser
 * has no synchronous SHA-256, so {@link computeManifestHash} is async (Web
 * Crypto). Everything that decides the hashed bytes is synchronous and
 * identical.
 */

export const MANIFEST_HASH_VERSION_PREFIX = 'v1:';

export interface ManifestSeriesRow {
  seriesId: string;
  title: string;
  sortOrder?: number | null;
  posterFilename?: string | null;
  posterSizeBytes?: number | null;
}

export interface ManifestEpisodeRow {
  seriesId: string;
  episodeNumber: number;
  title: string;
  caption: string;
  channelName: string;
  category: string;
  sourceLanguage: string;
  hasEmbeddedIndonesianSubtitle: boolean;
  contentKind?: string | null;
  sourceFilename: string;
  sourceSizeBytes?: number | null;
  declaredSizeBytes?: number | null;
}

export interface Manifest {
  series: readonly ManifestSeriesRow[];
  episodes: readonly ManifestEpisodeRow[];
}

type TupleValue = string | number | boolean | null;

export type CanonicalSeriesTuple = [
  seriesId: string,
  title: string,
  sortOrder: number | null,
  posterFilename: string | null,
  posterSizeBytes: number | null,
];

export type CanonicalEpisodeTuple = [
  seriesId: string,
  episodeNumber: number,
  title: string,
  caption: string,
  channelName: string,
  category: string,
  sourceLanguage: string,
  hasEmbeddedIndonesianSubtitle: boolean,
  contentKind: string | null,
  sourceFilename: string,
  sourceSizeBytes: number | null,
  declaredSizeBytes: number | null,
];

/** NFC, then trim both ends. Internal whitespace and case are preserved. */
export function normalizeManifestString(value: string): string {
  return value.normalize('NFC').trim();
}

/** NFC, then the basename (last `/`- or `\`-separated segment), THEN trim. */
export function normalizeManifestFilename(value: string): string {
  const segments = value.normalize('NFC').split(/[/\\]/);
  return (segments[segments.length - 1] ?? '').trim();
}

export function canonicalSeriesTuple(
  row: ManifestSeriesRow,
): CanonicalSeriesTuple {
  return [
    row.seriesId,
    normalizeManifestString(row.title),
    optionalInteger(row.sortOrder, 'sortOrder'),
    row.posterFilename == null
      ? null
      : normalizeManifestFilename(row.posterFilename),
    optionalInteger(row.posterSizeBytes, 'posterSizeBytes'),
  ];
}

export function canonicalEpisodeTuple(
  row: ManifestEpisodeRow,
): CanonicalEpisodeTuple {
  return [
    row.seriesId,
    requiredInteger(row.episodeNumber, 'episodeNumber'),
    normalizeManifestString(row.title),
    normalizeManifestString(row.caption),
    normalizeManifestString(row.channelName),
    normalizeManifestString(row.category),
    normalizeManifestString(row.sourceLanguage),
    requiredBoolean(row.hasEmbeddedIndonesianSubtitle),
    row.contentKind == null ? null : normalizeManifestString(row.contentKind),
    normalizeManifestFilename(row.sourceFilename),
    optionalInteger(row.sourceSizeBytes, 'sourceSizeBytes'),
    optionalInteger(row.declaredSizeBytes, 'declaredSizeBytes'),
  ];
}

/**
 * One manifest row in canonical order. `rowRef` is its zero-based canonical
 * position — the row's identity in the batch, NEVER a CSV line number.
 * `sourceIndex` is the row's index in the INPUT array, so the UI can map a
 * server finding back to the line the operator sees.
 */
export interface CanonicalRow<TTuple> {
  rowRef: number;
  sourceIndex: number;
  tuple: TTuple;
}

export function canonicalSeriesRows(
  rows: readonly ManifestSeriesRow[],
): CanonicalRow<CanonicalSeriesTuple>[] {
  return toCanonicalRows(rows, canonicalSeriesTuple);
}

export function canonicalEpisodeRows(
  rows: readonly ManifestEpisodeRow[],
): CanonicalRow<CanonicalEpisodeTuple>[] {
  return toCanonicalRows(rows, canonicalEpisodeTuple);
}

/** The exact JSON text that is hashed. */
export function canonicalManifestJson(manifest: Manifest): string {
  return canonicalJsonFromRows(
    canonicalSeriesRows(manifest.series),
    canonicalEpisodeRows(manifest.episodes),
  );
}

/** Same as {@link canonicalManifestJson}, from already-canonicalized rows (no second sort). */
export function canonicalJsonFromRows(
  series: readonly CanonicalRow<CanonicalSeriesTuple>[],
  episodes: readonly CanonicalRow<CanonicalEpisodeTuple>[],
): string {
  return JSON.stringify({
    series: series.map((row) => row.tuple),
    episodes: episodes.map((row) => row.tuple),
  });
}

export async function computeManifestHash(manifest: Manifest): Promise<string> {
  return hashCanonicalJson(canonicalManifestJson(manifest));
}

export async function hashCanonicalJson(
  canonicalJson: string,
): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalJson),
  );
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return `${MANIFEST_HASH_VERSION_PREFIX}${hex}`;
}

/**
 * Sorts by the full canonical tuple, then numbers the result. Never
 * collapses exact duplicates; `Array.prototype.sort` is stable, so identical
 * tuples keep input order (which cannot matter — they are identical).
 */
function toCanonicalRows<TRow, TTuple extends readonly TupleValue[]>(
  rows: readonly TRow[],
  toTuple: (row: TRow) => TTuple,
): CanonicalRow<TTuple>[] {
  return rows
    .map((row, sourceIndex) => ({ sourceIndex, tuple: toTuple(row) }))
    .sort((left, right) => compareTuples(left.tuple, right.tuple))
    .map((entry, rowRef) => ({ rowRef, ...entry }));
}

/** Total, locale-independent order over tuples of the same shape. */
export function compareTuples(
  left: readonly TupleValue[],
  right: readonly TupleValue[],
): number {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const order = compareValues(left[index] ?? null, right[index] ?? null);
    if (order !== 0) {
      return order;
    }
  }
  return left.length - right.length;
}

function typeRank(value: TupleValue): number {
  if (value === null) return 0;
  if (typeof value === 'number') return 1;
  if (typeof value === 'boolean') return 2;
  return 3;
}

function compareValues(left: TupleValue, right: TupleValue): number {
  const rankOrder = typeRank(left) - typeRank(right);
  if (rankOrder !== 0) {
    return rankOrder;
  }
  if (left === right || left === null || right === null) {
    return 0;
  }
  if (typeof left === 'number' && typeof right === 'number') {
    return left - right;
  }
  if (typeof left === 'boolean' && typeof right === 'boolean') {
    return Number(left) - Number(right);
  }
  // UTF-16 code-unit order — deliberately NOT localeCompare.
  return left < right ? -1 : 1;
}

function requiredInteger(value: number, field: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`Manifest field "${field}" must be a safe integer`);
  }
  return value;
}

function optionalInteger(
  value: number | null | undefined,
  field: string,
): number | null {
  return value == null ? null : requiredInteger(value, field);
}

function requiredBoolean(value: boolean): boolean {
  if (typeof value !== 'boolean') {
    throw new TypeError(
      'Manifest field "hasEmbeddedIndonesianSubtitle" must be a boolean',
    );
  }
  return value;
}
