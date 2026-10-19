/**
 * Bulk content import — the backend V1 contract, MIRRORED (not imported).
 *
 * Every value below is copied from the backend repository
 * (`short-drama-backend`, branch `feat/bulk-content-import`, Slices 2B-2..2B-6)
 * and must change only when the backend's own value changes. Local validation
 * built on these is UX assistance; the backend stays the authority.
 *
 * Sources:
 * - `src/bulk-import/bulk-import.constants.ts`
 * - `src/bulk-import/dto/create-import-batch.dto.ts`
 * - `src/bulk-import/dto/register-import-series.dto.ts`
 * - `src/bulk-import/dto/register-import-episodes.dto.ts`
 * - `src/bulk-import/import-source-content-type.ts`
 * - `src/videos/video-category.constants.ts` (`VIDEO_CATEGORIES`)
 * - `src/videos/video-content-kind.types.ts` (`VideoContentKind`)
 * - `src/media/media-upload.constants.ts` (`MAX_UPLOAD_BYTES`)
 * - `src/series/series-cover.constants.ts` (`MAX_SERIES_COVER_UPLOAD_BYTES`)
 */

/** `MAX_IMPORT_SERIES_COUNT`: `seriesCount` is 0..1000. */
export const MAX_IMPORT_SERIES_COUNT = 1000;
/** `MAX_IMPORT_EPISODE_COUNT`: `episodeCount` is 1..20,000. */
export const MAX_IMPORT_EPISODE_COUNT = 20_000;
export const MIN_IMPORT_EPISODE_COUNT = 1;

/** `MAX_IMPORT_BATCH_NAME_LENGTH`. */
export const MAX_IMPORT_BATCH_NAME_LENGTH = 200;

/** `MAX_IMPORT_ROWS_PER_REQUEST`: rows per series/episode registration request. */
export const MAX_IMPORT_ROWS_PER_REQUEST = 100;

/**
 * `MAX_PREPARE_ROWS_PER_REQUEST`: rowRefs per `prepare-uploads` / `retry`
 * request (both share the presign throttle of 60 requests/minute/IP).
 */
export const MAX_PREPARE_ROWS_PER_REQUEST = 25;

/** `ALLOWED_UPLOAD_CONTENT_TYPES`: the only type an episode source PUT may carry. */
export const ALLOWED_SOURCE_CONTENT_TYPES = ['video/mp4'] as const;

/** `MAX_IMPORT_ITEMS_PAGE_SIZE`: the largest `limit` of `GET .../items`. */
export const MAX_IMPORT_ITEMS_PAGE_SIZE = 200;

/** `MAX_IMPORT_FILENAME_LENGTH`. */
export const MAX_IMPORT_FILENAME_LENGTH = 255;

/** `POSTGRES_INT_MAX`: the ceiling of every `Int` column. */
export const POSTGRES_INT_MAX = 2_147_483_647;

/** `MAX_UPLOAD_BYTES`: the largest `sourceSizeBytes` the episode DTO accepts. */
export const MAX_SOURCE_UPLOAD_BYTES = 2_147_483_647;

/** `MAX_SERIES_COVER_UPLOAD_BYTES`: the largest `posterSizeBytes` (10 MiB). */
export const MAX_POSTER_SIZE_BYTES = 10 * 1024 * 1024;

/**
 * The backend's JSON body limit (`JSON_BODY_LIMIT = '256kb'` in `src/main.ts`).
 * Registration chunks are also capped by serialized size, well below it.
 */
export const BACKEND_JSON_BODY_LIMIT_BYTES = 256 * 1024;

/**
 * `BARE_FILENAME_PATTERN`: no `/` or `\`, not exactly `.` or `..`, and no
 * ASCII control characters.
 */
export const BARE_FILENAME_PATTERN =
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  /^(?!\.{1,2}$)[^/\\\u0000-\u001f\u007f]+$/;

/** `VIDEO_CATEGORIES` — compared case-sensitively by the backend (`@IsIn`). */
export const VIDEO_CATEGORIES = [
  'action',
  'comedy',
  'drama',
  'romance',
] as const;

/** `VideoContentKind` values. */
export const CONTENT_KINDS = ['drama', 'qa_fixture'] as const;

/**
 * `contentTypeForSourceFilename`: the only source extension that maps to an
 * allowed upload content type (compared case-insensitively).
 */
export const SUPPORTED_SOURCE_EXTENSIONS = ['.mp4'] as const;

/** DTO string bounds (`@Length(min, max)`), mirrored per field. */
export const FIELD_LENGTH = {
  seriesId: { min: 1, max: 200 },
  seriesTitle: { min: 1, max: 200 },
  episodeTitle: { min: 1, max: 200 },
  caption: { min: 1, max: 2000 },
  channelName: { min: 1, max: 200 },
  sourceLanguage: { min: 1, max: 20 },
  filename: { min: 1, max: MAX_IMPORT_FILENAME_LENGTH },
} as const;

/** DTO integer bounds (`@Min` / `@Max`), mirrored per field. */
export const FIELD_RANGE = {
  sortOrder: { min: 0, max: POSTGRES_INT_MAX },
  posterSizeBytes: { min: 1, max: MAX_POSTER_SIZE_BYTES },
  episodeNumber: { min: 1, max: POSTGRES_INT_MAX },
  declaredSizeBytes: { min: 1, max: POSTGRES_INT_MAX },
  sourceSizeBytes: { min: 1, max: MAX_SOURCE_UPLOAD_BYTES },
} as const;

/**
 * The string length class-validator's `@Length` measures (validator.js
 * `isLength`, validator 13.15.35 — same regexes): UTF-16 length minus
 * surrogate pairs and variation selectors that follow a non-selector — so an
 * emoji counts once, exactly as the backend counts it.
 */
export function validatorLength(value: string): number {
  const surrogatePairs = value.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g) ?? [];
  const presentationSequences =
    value.match(/[^\uFE0F\uFE0E][\uFE0F\uFE0E]/g) ?? [];
  return value.length - surrogatePairs.length - presentationSequences.length;
}

/** Whether `filename`'s extension maps to an allowed upload content type. */
export function isSupportedSourceFilename(filename: string): boolean {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0) {
    return false;
  }
  const extension = filename.slice(dot).toLowerCase();
  return (SUPPORTED_SOURCE_EXTENSIONS as readonly string[]).includes(extension);
}
