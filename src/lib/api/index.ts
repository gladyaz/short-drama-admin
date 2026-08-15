export {
  apiFetch,
  setAccessTokenProvider,
  setUnauthorizedHandler,
} from './client';
export type { ApiRequestOptions } from './client';
export { fetchWhoami, login, logout, refreshTokens } from './auth';
export {
  archiveSeries,
  completeSeriesCoverUpload,
  createSeries,
  createSeriesCoverUpload,
  deleteSeries,
  fetchSeriesById,
  fetchSeriesList,
  unarchiveSeries,
  updateSeries,
} from './series';
export type {
  CompleteSeriesCoverUploadInput,
  CreateSeriesCoverUploadInput,
  CreateSeriesInput,
  ListSeriesParams,
  UpdateSeriesInput,
} from './series';
export {
  completeMediaUpload,
  fetchAdminMedia,
  fetchAdminMediaList,
  publishMedia,
  unpublishMedia,
  updateAccessTier,
} from './media';
export type { AdminMediaListFilters } from './media';
export { updateMediaMetadata } from './media-metadata';
export type { UpdateMediaMetadataInput } from './media-metadata';
export { createMediaUpload } from './media-upload';
export type { CreateMediaUploadInput } from './media-upload';
export { fetchVideoFeed } from './videos';
export { ApiError, isApiErrorBody } from './errors';
export type { ApiErrorBody } from './errors';
export type {
  AdminMediaDto,
  AdminMediaListResponseDto,
  AdminRoleStatusDto,
  AuthResponseDto,
  AuthUserDto,
  CreateMediaUploadResponseDto,
  CreateSeriesCoverUploadResponseDto,
  KnownApiErrorCode,
  MediaAssetUploadResponseDto,
  MediaLifecycleState,
  PresignedUploadDto,
  SeriesDto,
  SeriesWithCoverDto,
  VideoResponseDto,
} from './types';
