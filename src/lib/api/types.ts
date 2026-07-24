/**
 * Backend DTO shapes, hand-mirrored from the NestJS backend so the admin
 * client is typed against the real wire contract. These are copied verbatim
 * (not imported) because `short-drama-admin` is a separate repository from
 * `short-drama-backend`; if a backend DTO changes, update the corresponding
 * shape here.
 *
 * Sources (backend repo):
 *   - src/auth/auth.types.ts
 *   - src/admin/admin.types.ts
 *   - src/media/media.types.ts
 *   - src/media/media-lifecycle.types.ts
 *   - src/videos/video.types.ts
 *   - src/common/errors/app-error-code.ts
 *
 * Only endpoint-agnostic DTOs are seeded here for 11C-A1 (foundation). The
 * request bodies and endpoint-specific hooks land in A2+.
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

/* ---------------------------------------------------------------------------
 * Public videos  (src/videos/video.types.ts)
 * ------------------------------------------------------------------------- */

/**
 * The public feed shape returned by `GET /videos/feed` and `GET /videos/:id`.
 * The admin series/episode views group published rows from this endpoint until
 * dedicated admin inventory endpoints exist (badged, gated to 11C-1+).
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
  // Envelope codes the exception filter emits for non-AppException errors.
  | 'HTTP_ERROR'
  | 'INTERNAL_ERROR';
