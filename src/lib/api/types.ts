/**
 * Backend DTO shapes, hand-mirrored from the NestJS backend so the admin
 * client is typed against the real wire contract. These are copied verbatim
 * (not imported) because `short-drama-admin` is a separate repository from
 * `short-drama-backend`; if a backend DTO changes, update the corresponding
 * shape here.
 *
 * Sources (backend repo), current as of the frozen contract
 * (`short-drama-backend/docs/admin-api-contract.md`, commit `1214f2c`, work
 * unit 11F-5):
 *   - src/auth/auth.types.ts
 *   - src/admin/admin.types.ts
 *   - src/media/media.types.ts
 *   - src/media/media-lifecycle.types.ts
 *   - src/series/series.types.ts
 *   - src/videos/video.types.ts
 *   - src/common/errors/app-error-code.ts
 */

/* ---------------------------------------------------------------------------
 * Auth  (src/auth/auth.types.ts)
 * ------------------------------------------------------------------------- */

export interface AuthUserDto {
  id: string;
  email: string;
  displayName?: string;
}

export interface AuthResponseDto {
  user: AuthUserDto;
  /** Short-lived JWT (~15 min). Kept in memory only; never persisted. */
  accessToken: string;
  /**
   * Opaque, high-entropy refresh token, returned exactly once at
   * issuance/rotation. Stored by the client in `sessionStorage` only (never
   * `localStorage`), and never logged.
   */
  refreshToken: string;
}

/* ---------------------------------------------------------------------------
 * Admin role  (src/admin/admin.types.ts)
 * ------------------------------------------------------------------------- */

export interface AdminRoleStatusDto {
  userId: string;
  role: string;
}

/* ---------------------------------------------------------------------------
 * Media lifecycle  (src/media/media-lifecycle.types.ts)
 * ------------------------------------------------------------------------- */

/**
 * The five media lifecycle states. At rest the backend stores this as a plain
 * string column, but every value that flows through the lifecycle service is
 * one of these. Exposed as a union so the client can narrow safely.
 */
export type MediaLifecycleState =
  'draft' | 'ready' | 'published' | 'unpublished' | 'failed';

/* ---------------------------------------------------------------------------
 * Admin media  (src/media/media.types.ts)
 * ------------------------------------------------------------------------- */

/**
 * The admin-facing view of a `Video` row. Unlike the public feed shape
 * (`VideoResponseDto`), this exposes object-storage keys and `lifecycleState`
 * and never computes a `playbackUrl` (a draft/ready row has no guaranteed
 * streamable file yet). `lifecycleState` is `string` on the wire; use
 * `MediaLifecycleState` when narrowing.
 */
export interface AdminMediaDto {
  id: string;
  seriesId: string;
  title: string;
  episodeNumber: number;
  channelName: string;
  caption: string;
  category: string;
  sourceLanguage: string;
  hasEmbeddedIndonesianSubtitle: boolean;
  lifecycleState: string;
  objectStorageKey: string | null;
  objectStorageVariant: string | null;
  coverImageKey: string | null;
  thumbnailImageKey: string | null;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  /**
   * Work units 11E-3/11F-4: the DB-backed per-episode access-tier override —
   * the admin POLICY input, not the result. `null` means "no override: the
   * backend's default policy decides". Exposed only here, never on the
   * public `VideoResponseDto`. Settable via the real
   * `PATCH /admin/media/:id/access-tier`.
   */
  accessTierOverride: 'free' | 'premium' | null;
  /**
   * Backend checkpoint `3c72516` ("Episode Access-Tier + Category Contract
   * Hardening"): the resolved EFFECTIVE tier — what users currently receive
   * for this episode, computed by the backend's own authoritative
   * `resolveAccessTier` (the same function behind the public
   * `VideoResponseDto.accessTier`). This is the ONLY source of the effective
   * tier in this client: the UI displays it as-is and never re-derives it
   * from `episodeNumber` or `accessTierOverride`.
   */
  accessTier: 'free' | 'premium';
}

export interface PresignedUploadDto {
  url: string;
  key: string;
  expiresAt: string;
}

export interface CreateMediaUploadResponseDto {
  media: AdminMediaDto;
  upload: PresignedUploadDto;
}

export interface MediaAssetUploadResponseDto {
  media: AdminMediaDto;
  upload: PresignedUploadDto;
}

/**
 * Response of `GET /admin/media` (work unit 11E-1, filters extended in
 * 11F-2): a paginated slice of the admin inventory, across ALL lifecycle
 * states (draft/ready/published/unpublished/failed) — unlike the public
 * feed, which only ever returns `published` rows.
 */
export interface AdminMediaListResponseDto {
  items: AdminMediaDto[];
  total: number;
  page: number;
  pageSize: number;
}

/* ---------------------------------------------------------------------------
 * Admin series  (src/series/series.types.ts)
 * ------------------------------------------------------------------------- */

/**
 * The admin-facing view of a `Series` row (work unit 11E-4, extended in
 * 11F-1). A lightweight, additive metadata table — purely optional
 * annotation of an existing `Video.seriesId` grouping. Never exposed on the
 * public feed.
 */
export interface SeriesDto {
  id: string;
  title: string;
  coverImageKey: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  /** `null` = active; an ISO 8601 timestamp = soft-archived at that time. */
  archivedAt: string | null;
}

/**
 * The read-surface shape for `GET /admin/series`, `GET /admin/series/:id`, and
 * `POST /admin/series/:id/cover/complete` (backend commit `3190d93`,
 * `src/series/series.types.ts`) — `SeriesDto` plus a ready-to-use presigned
 * `coverUrl`.
 *
 * Deliberately NOT returned by `POST /admin/series`, `PATCH /admin/series/:id`,
 * or archive/unarchive: those still return the plain {@link SeriesDto}, because
 * minting a signed URL on every write would be a needless R2 round trip. Any
 * flow that mutates the cover through PATCH (i.e. removal) must therefore
 * REFETCH a read path to obtain the authoritative `coverUrl`.
 */
export interface SeriesWithCoverDto extends SeriesDto {
  /**
   * A short-lived presigned R2 GET URL, or `null` when `coverImageKey` is
   * unset — including for an archived or episode-less series, which this DTO
   * reports truthfully rather than omitting. Never fabricated client-side.
   */
  coverUrl: string | null;
}

/**
 * Response of `POST /admin/series/:id/cover` (presign-init). Carries only the
 * presigned upload target: nothing is persisted on `Series` at presign time, so
 * there is no updated series row to echo back.
 */
export interface CreateSeriesCoverUploadResponseDto {
  upload: PresignedUploadDto;
}

/* ---------------------------------------------------------------------------
 * Public videos  (src/videos/video.types.ts)
 * ------------------------------------------------------------------------- */

/**
 * The public feed shape returned by `GET /videos/feed` and `GET /videos/:id`.
 * As of Slice #4 (work unit 11F-6), the admin Series/Media pages source their
 * data from the real `GET /admin/series` and `GET /admin/media` endpoints
 * instead (those return ALL lifecycle states, not just `published`), so this
 * type is not currently consumed by any admin UI surface — it remains here,
 * typed and real (`src/lib/api/videos.ts`), as the public, unauthenticated
 * feed contract.
 */
export interface VideoResponseDto {
  id: string;
  seriesId: string;
  title: string;
  episodeNumber: number;
  channelName: string;
  caption: string;
  category: string;
  storageKey: string;
  playbackUrl: string;
  thumbnailUrl?: string;
  sourceLanguage: string;
  hasEmbeddedIndonesianSubtitle: boolean;
  likeCount: number;
  durationSeconds?: number;
  width?: number;
  height?: number;
}

/* ---------------------------------------------------------------------------
 * Error codes  (src/common/errors/app-error-code.ts)
 * ------------------------------------------------------------------------- */

/**
 * Known backend error codes carried in the error envelope's `code` field.
 * The client treats `ApiError.code` as an open `string` (forward-compatible
 * with codes added later), but this union documents the values the backend
 * emits today and can be used for exhaustive handling.
 */
export type KnownApiErrorCode =
  | 'VIDEO_NOT_FOUND'
  | 'MEDIA_FILE_NOT_FOUND'
  | 'INVALID_MEDIA_RANGE'
  | 'INVALID_STORAGE_PATH'
  | 'EMAIL_ALREADY_REGISTERED'
  | 'INVALID_CREDENTIALS'
  | 'INVALID_REFRESH_TOKEN'
  | 'INVALID_ACCESS_TOKEN'
  | 'ENTITLEMENT_REQUIRED'
  | 'DEV_TOOLS_DISABLED'
  | 'USER_NOT_FOUND'
  | 'INVALID_MEDIA_LIFECYCLE_TRANSITION'
  | 'ADMIN_ROLE_REQUIRED'
  // Work unit 11F-1..11F-3 (Slice #4): series + media-metadata error codes.
  | 'SERIES_NOT_FOUND'
  | 'SERIES_ALREADY_EXISTS'
  | 'SERIES_HAS_PUBLISHED_EPISODES'
  | 'DUPLICATE_EPISODE_NUMBER'
  | 'EMPTY_MEDIA_METADATA_UPDATE'
  | 'EMPTY_SERIES_UPDATE'
  // Work unit 11L-B3 (Slice 11L): hardened `complete-upload` verification —
  // `MEDIA_FILE_NOT_FOUND` above is reused for "no object at the key" (400);
  // these two are new 409s for a real-but-wrong upload. On any of the three,
  // the row stays `draft` and the same `complete-upload` call is retryable.
  | 'UPLOAD_SIZE_MISMATCH'
  | 'UPLOAD_CONTENT_TYPE_MISMATCH'
  // Series cover upload contract (backend `3190d93`). All four are emitted by
  // `POST /admin/series/:id/cover/complete`; on every one of them the backend
  // leaves `Series.coverImageKey` completely untouched, so the previously
  // saved poster stays authoritative.
  | 'SERIES_COVER_KEY_INVALID'
  | 'SERIES_COVER_KEY_SUPERSEDED'
  | 'SERIES_COVER_CONTENT_TYPE_NOT_ALLOWED'
  | 'SERIES_COVER_SIZE_OUT_OF_BOUND'
  // Envelope codes the exception filter emits for non-AppException errors.
  | 'HTTP_ERROR'
  | 'INTERNAL_ERROR';
