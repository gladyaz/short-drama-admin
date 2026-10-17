import type {
  ImportEpisodeRowInput,
  ImportSeriesRowInput,
} from '../api/import-batches';
import {
  BACKEND_JSON_BODY_LIMIT_BYTES,
  MAX_IMPORT_ROWS_PER_REQUEST,
} from './contract';
import type {
  CanonicalEpisodeTuple,
  CanonicalRow,
  CanonicalSeriesTuple,
} from './manifest-hash';

/**
 * Canonical manifest rows → registration request rows, and request chunks.
 *
 * Request rows are built FROM THE CANONICAL TUPLES — the exact normalized
 * values that were hashed — so the rows the backend stores rebuild to the
 * same manifest hash at prepare time. `rowRef` is the canonical position.
 * Absent optional values are omitted (never `null`; see
 * `ImportSeriesRowInput`).
 */

export function toSeriesRowInput(
  row: CanonicalRow<CanonicalSeriesTuple>,
): ImportSeriesRowInput {
  const [seriesId, title, sortOrder, posterFilename, posterSizeBytes] =
    row.tuple;
  return {
    rowRef: row.rowRef,
    seriesId,
    title,
    ...(sortOrder === null ? {} : { sortOrder }),
    ...(posterFilename === null ? {} : { posterFilename }),
    ...(posterSizeBytes === null ? {} : { posterSizeBytes }),
  };
}

export function toEpisodeRowInput(
  row: CanonicalRow<CanonicalEpisodeTuple>,
): ImportEpisodeRowInput {
  const [
    seriesId,
    episodeNumber,
    title,
    caption,
    channelName,
    category,
    sourceLanguage,
    hasEmbeddedIndonesianSubtitle,
    contentKind,
    sourceFilename,
    sourceSizeBytes,
    declaredSizeBytes,
  ] = row.tuple;
  return {
    rowRef: row.rowRef,
    seriesId,
    episodeNumber,
    title,
    caption,
    channelName,
    category,
    sourceLanguage,
    hasEmbeddedIndonesianSubtitle,
    ...(contentKind === null ? {} : { contentKind }),
    sourceFilename,
    ...(sourceSizeBytes === null ? {} : { sourceSizeBytes }),
    ...(declaredSizeBytes === null ? {} : { declaredSizeBytes }),
  };
}

/**
 * Serialized-size budget per request: half the backend's 256 KB JSON body
 * limit. 100 episode rows with maximal multi-byte captions (2,000 CJK
 * characters ≈ 6 KB each) would exceed the limit, so chunks are capped by
 * BYTES as well as by the backend's 100-row maximum.
 */
export const MAX_CHUNK_BYTES = BACKEND_JSON_BODY_LIMIT_BYTES / 2;

const encoder = new TextEncoder();

/** Splits rows into chunks of ≤ 100 rows and ≤ {@link MAX_CHUNK_BYTES}. */
export function chunkRows<TRow>(
  rows: readonly TRow[],
  maxRows: number = MAX_IMPORT_ROWS_PER_REQUEST,
  maxBytes: number = MAX_CHUNK_BYTES,
): TRow[][] {
  const chunks: TRow[][] = [];
  let current: TRow[] = [];
  let currentBytes = 0;

  for (const row of rows) {
    // +1 for the comma between array elements.
    const rowBytes = encoder.encode(JSON.stringify(row)).length + 1;
    if (
      current.length > 0 &&
      (current.length >= maxRows || currentBytes + rowBytes > maxBytes)
    ) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(row);
    currentBytes += rowBytes;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}
