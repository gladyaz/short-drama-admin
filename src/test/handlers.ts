import { http, HttpResponse } from 'msw';
import type { RequestHandler } from 'msw';
import type {
  AdminMediaDto,
  AdminRoleStatusDto,
  ApiErrorBody,
  AuthResponseDto,
  CreateMediaUploadResponseDto,
  VideoResponseDto,
} from '../lib/api';

/**
 * MSW request handlers shared across the test suite, plus the fixed
 * fixture values individual tests assert against. Handlers respond purely
 * based on request content (credentials / bearer token / refresh token), not
 * mutable module state, so tests stay isolated from each other without
 * relying on handler ordering or `server.resetHandlers()` timing.
 *
 * Individual tests may still override a handler with `server.use(...)` for a
 * one-off case (e.g. a 500, or a sequenced 401-then-200 for the
 * refresh-on-401 test).
 */

export const ADMIN_EMAIL = 'admin@shortdrama.test';
export const ADMIN_PASSWORD = 'correct-horse-battery-staple';
export const ADMIN_USER_ID = 'admin-user-1';
export const ADMIN_ACCESS_TOKEN = 'mock-admin-access-token';
export const ADMIN_REFRESH_TOKEN = 'mock-admin-refresh-token';
export const ROTATED_ADMIN_ACCESS_TOKEN = 'mock-admin-access-token-rotated';
export const ROTATED_ADMIN_REFRESH_TOKEN = 'mock-admin-refresh-token-rotated';

export const NON_ADMIN_EMAIL = 'viewer@shortdrama.test';
export const NON_ADMIN_PASSWORD = 'another-strong-password';
export const NON_ADMIN_USER_ID = 'non-admin-user-1';
export const NON_ADMIN_ACCESS_TOKEN = 'mock-non-admin-access-token';
export const NON_ADMIN_REFRESH_TOKEN = 'mock-non-admin-refresh-token';

function invalidCredentials(): ApiErrorBody {
  return {
    statusCode: 401,
    code: 'INVALID_CREDENTIALS',
    message: 'Invalid email or password',
  };
}

function invalidAccessToken(): ApiErrorBody {
  return {
    statusCode: 401,
    code: 'INVALID_ACCESS_TOKEN',
    message: 'Invalid or expired access token',
  };
}

function invalidRefreshToken(): ApiErrorBody {
  return {
    statusCode: 401,
    code: 'INVALID_REFRESH_TOKEN',
    message: 'Invalid or expired refresh token',
  };
}

function adminRoleRequired(): ApiErrorBody {
  return {
    statusCode: 403,
    code: 'ADMIN_ROLE_REQUIRED',
    message: 'Admin role required',
  };
}

function mediaNotFound(): ApiErrorBody {
  return {
    statusCode: 404,
    code: 'VIDEO_NOT_FOUND',
    message: 'Media not found',
  };
}

/**
 * Mirrors `AdminMediaController`'s `@UseGuards(JwtAuthGuard, AdminGuard)` —
 * every `/admin/media*` handler below calls this first so a request without
 * a valid admin bearer token gets the same 401/403 shape the real backend
 * would return. Returns `null` when the request is authorized.
 */
function adminMediaAuthError(request: Request): ApiErrorBody | null {
  const token = bearerTokenFrom(request);
  if (token === ADMIN_ACCESS_TOKEN || token === ROTATED_ADMIN_ACCESS_TOKEN) {
    return null;
  }
  if (token === NON_ADMIN_ACCESS_TOKEN) {
    return adminRoleRequired();
  }
  return invalidAccessToken();
}

function adminAuthResponse(): AuthResponseDto {
  return {
    user: { id: ADMIN_USER_ID, email: ADMIN_EMAIL, displayName: 'Admin' },
    accessToken: ADMIN_ACCESS_TOKEN,
    refreshToken: ADMIN_REFRESH_TOKEN,
  };
}

function rotatedAdminAuthResponse(): AuthResponseDto {
  return {
    user: { id: ADMIN_USER_ID, email: ADMIN_EMAIL, displayName: 'Admin' },
    accessToken: ROTATED_ADMIN_ACCESS_TOKEN,
    refreshToken: ROTATED_ADMIN_REFRESH_TOKEN,
  };
}

function nonAdminAuthResponse(): AuthResponseDto {
  return {
    user: {
      id: NON_ADMIN_USER_ID,
      email: NON_ADMIN_EMAIL,
      displayName: 'Viewer',
    },
    accessToken: NON_ADMIN_ACCESS_TOKEN,
    refreshToken: NON_ADMIN_REFRESH_TOKEN,
  };
}

interface LoginRequestBody {
  email?: string;
  password?: string;
}

interface RefreshRequestBody {
  refreshToken?: string;
}

function bearerTokenFrom(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) {
    return null;
  }
  return header.slice('Bearer '.length).trim();
}

/* ---------------------------------------------------------------------------
 * Video feed (`GET /videos/feed`) — used by Series management (11C-A4). The
 * fixture spans two `seriesId`s and two `category` values so tests can
 * assert grouping, episode counts, and both search and category filtering.
 * ------------------------------------------------------------------------- */

export const SERIES_ALPHA_ID = 'series-alpha';
export const SERIES_BETA_ID = 'series-beta';

/** Exported so individual test files can build custom feed fixtures (e.g. episode-tier tests, 11C-A5) without duplicating the default field set. */
export function videoFixture(
  overrides: Partial<VideoResponseDto> &
    Pick<
      VideoResponseDto,
      'id' | 'seriesId' | 'episodeNumber' | 'title' | 'category'
    >,
): VideoResponseDto {
  return {
    channelName: 'Test Channel',
    caption: 'Test caption',
    storageKey: 'videos/test.mp4',
    playbackUrl: 'https://cdn.example.test/videos/test.mp4',
    sourceLanguage: 'id',
    hasEmbeddedIndonesianSubtitle: true,
    likeCount: 0,
    ...overrides,
  };
}

export const VIDEO_FEED_FIXTURE: VideoResponseDto[] = [
  videoFixture({
    id: 'video-alpha-1',
    seriesId: SERIES_ALPHA_ID,
    episodeNumber: 1,
    title: 'Alpha Beginnings',
    category: 'Romance',
  }),
  videoFixture({
    id: 'video-alpha-2',
    seriesId: SERIES_ALPHA_ID,
    episodeNumber: 2,
    title: 'Alpha Rising',
    category: 'Romance',
  }),
  videoFixture({
    id: 'video-alpha-3',
    seriesId: SERIES_ALPHA_ID,
    episodeNumber: 3,
    title: 'Alpha Finale',
    category: 'Romance',
  }),
  videoFixture({
    id: 'video-beta-1',
    seriesId: SERIES_BETA_ID,
    episodeNumber: 1,
    title: 'Beta Origins',
    category: 'Thriller',
  }),
  videoFixture({
    id: 'video-beta-2',
    seriesId: SERIES_BETA_ID,
    episodeNumber: 2,
    title: 'Beta Endgame',
    category: 'Thriller',
  }),
];

/* ---------------------------------------------------------------------------
 * Admin media (`GET/POST /admin/media/:id[...]`) — used by "manage media by
 * ID" and the episode list's Unpublish action (11C-A5). Handlers respond
 * purely from request content (the `:id` param + bearer token), not mutable
 * module state, per the file-level convention above.
 * ------------------------------------------------------------------------- */

export const ADMIN_MEDIA_READY_ID = 'media-ready-1';
export const ADMIN_MEDIA_PUBLISHED_ID = 'media-published-1';
export const ADMIN_MEDIA_DRAFT_ID = 'media-draft-1';
export const ADMIN_MEDIA_FAILED_ID = 'media-failed-1';
export const ADMIN_MEDIA_UNKNOWN_ID = 'media-does-not-exist';

function adminMediaFixture(
  overrides: Partial<AdminMediaDto> &
    Pick<AdminMediaDto, 'id' | 'lifecycleState'>,
): AdminMediaDto {
  return {
    seriesId: SERIES_ALPHA_ID,
    title: 'Alpha Extra Cut',
    episodeNumber: 4,
    channelName: 'Test Channel',
    caption: 'Test caption',
    category: 'Romance',
    sourceLanguage: 'id',
    hasEmbeddedIndonesianSubtitle: true,
    objectStorageKey: null,
    objectStorageVariant: null,
    coverImageKey: null,
    thumbnailImageKey: null,
    durationSeconds: null,
    width: null,
    height: null,
    ...overrides,
  };
}

const ADMIN_MEDIA_BY_ID: Record<string, AdminMediaDto> = {
  [ADMIN_MEDIA_READY_ID]: adminMediaFixture({
    id: ADMIN_MEDIA_READY_ID,
    lifecycleState: 'ready',
    objectStorageKey: 'media/media-ready-1/source.mp4',
    objectStorageVariant: 'source',
    durationSeconds: 120,
    width: 1080,
    height: 1920,
  }),
  [ADMIN_MEDIA_PUBLISHED_ID]: adminMediaFixture({
    id: ADMIN_MEDIA_PUBLISHED_ID,
    lifecycleState: 'published',
    objectStorageKey: 'media/media-published-1/source.mp4',
    objectStorageVariant: 'source',
    durationSeconds: 150,
    width: 1080,
    height: 1920,
  }),
  [ADMIN_MEDIA_DRAFT_ID]: adminMediaFixture({
    id: ADMIN_MEDIA_DRAFT_ID,
    lifecycleState: 'draft',
  }),
  [ADMIN_MEDIA_FAILED_ID]: adminMediaFixture({
    id: ADMIN_MEDIA_FAILED_ID,
    lifecycleState: 'failed',
  }),
};

/**
 * Used by the two real transition routes for ids outside
 * {@link ADMIN_MEDIA_BY_ID} (e.g. the feed's own `video-*` ids, when
 * Unpublish is clicked from the episode list) — synthesizes a plausible
 * `AdminMediaDto` echoing the requested lifecycle state, the same way the
 * real backend would return the updated row.
 */
function transitionedAdminMediaDto(
  id: string,
  lifecycleState: AdminMediaDto['lifecycleState'],
): AdminMediaDto {
  const known = ADMIN_MEDIA_BY_ID[id];
  if (known) {
    return { ...known, lifecycleState };
  }
  return adminMediaFixture({
    id,
    lifecycleState,
    title: 'Untitled episode',
    episodeNumber: 1,
    objectStorageKey: `videos/${id}/source.mp4`,
    objectStorageVariant: 'source',
    durationSeconds: 90,
    width: 1080,
    height: 1920,
  });
}

/* ---------------------------------------------------------------------------
 * Create media upload (`POST /admin/media`) — the real, admin-guarded
 * draft-create call used by the "New episode" upload flow (11C-A6). Returns
 * a synthesized `draft` `AdminMediaDto` (echoing the submitted metadata,
 * matching how the real backend's `AdminMediaService.createUpload` behaves)
 * plus a fixed, obviously-fake presigned URL — nothing ever actually PUTs
 * bytes there; the byte transfer is always the mock adapter
 * (`src/lib/upload/upload-adapter.ts`).
 * ------------------------------------------------------------------------- */

export const CREATED_DRAFT_MEDIA_ID = 'media-created-draft-1';
export const MOCK_PRESIGNED_UPLOAD_URL =
  'https://mock-presigned.example.test/put/media-created-draft-1';
export const MOCK_PRESIGNED_UPLOAD_KEY =
  'media/media-created-draft-1/source.mp4';

interface CreateMediaUploadRequestBody {
  seriesId?: string;
  title?: string;
  episodeNumber?: number;
  channelName?: string;
  caption?: string;
  category?: string;
  sourceLanguage?: string;
  hasEmbeddedIndonesianSubtitle?: boolean;
  contentType?: string;
}

function createMediaUploadResponse(
  body: CreateMediaUploadRequestBody,
): CreateMediaUploadResponseDto {
  return {
    media: adminMediaFixture({
      id: CREATED_DRAFT_MEDIA_ID,
      lifecycleState: 'draft',
      seriesId: body.seriesId ?? SERIES_ALPHA_ID,
      title: body.title ?? 'Untitled draft',
      episodeNumber: body.episodeNumber ?? 1,
      channelName: body.channelName ?? 'Test Channel',
      caption: body.caption ?? 'Test caption',
      category: body.category ?? 'Romance',
      sourceLanguage: body.sourceLanguage ?? 'id',
      hasEmbeddedIndonesianSubtitle: body.hasEmbeddedIndonesianSubtitle ?? true,
      objectStorageKey: MOCK_PRESIGNED_UPLOAD_KEY,
      objectStorageVariant: 'source',
    }),
    upload: {
      url: MOCK_PRESIGNED_UPLOAD_URL,
      key: MOCK_PRESIGNED_UPLOAD_KEY,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    },
  };
}

export const handlers: RequestHandler[] = [
  http.post('*/admin/media', async ({ request }) => {
    const authError = adminMediaAuthError(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const body = (await request.json()) as CreateMediaUploadRequestBody;
    return HttpResponse.json(createMediaUploadResponse(body), {
      status: 201,
    });
  }),

  http.post('*/auth/login', async ({ request }) => {
    const body = (await request.json()) as LoginRequestBody;

    if (body.email === ADMIN_EMAIL && body.password === ADMIN_PASSWORD) {
      return HttpResponse.json(adminAuthResponse(), { status: 200 });
    }
    if (
      body.email === NON_ADMIN_EMAIL &&
      body.password === NON_ADMIN_PASSWORD
    ) {
      return HttpResponse.json(nonAdminAuthResponse(), { status: 200 });
    }
    return HttpResponse.json(invalidCredentials(), { status: 401 });
  }),

  http.post('*/auth/refresh', async ({ request }) => {
    const body = (await request.json()) as RefreshRequestBody;

    if (body.refreshToken === ADMIN_REFRESH_TOKEN) {
      return HttpResponse.json(rotatedAdminAuthResponse(), { status: 200 });
    }
    return HttpResponse.json(invalidRefreshToken(), { status: 401 });
  }),

  http.post('*/auth/logout', () => {
    return HttpResponse.json({ success: true }, { status: 200 });
  }),

  http.get('*/admin/whoami', ({ request }) => {
    const token = bearerTokenFrom(request);

    if (token === ADMIN_ACCESS_TOKEN || token === ROTATED_ADMIN_ACCESS_TOKEN) {
      const body: AdminRoleStatusDto = { userId: ADMIN_USER_ID, role: 'admin' };
      return HttpResponse.json(body, { status: 200 });
    }
    if (token === NON_ADMIN_ACCESS_TOKEN) {
      return HttpResponse.json(adminRoleRequired(), { status: 403 });
    }
    return HttpResponse.json(invalidAccessToken(), { status: 401 });
  }),

  // Public, unguarded on the real backend (`VideosController.getFeed` has no
  // `@UseGuards`) — responds the same regardless of the bearer token.
  http.get('*/videos/feed', () => {
    return HttpResponse.json(VIDEO_FEED_FIXTURE, { status: 200 });
  }),

  http.get('*/admin/media/:id', ({ request, params }) => {
    const authError = adminMediaAuthError(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const media = ADMIN_MEDIA_BY_ID[params.id as string];
    if (!media) {
      return HttpResponse.json(mediaNotFound(), { status: 404 });
    }
    return HttpResponse.json(media, { status: 200 });
  }),

  http.post('*/admin/media/:id/publish', ({ request, params }) => {
    const authError = adminMediaAuthError(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const id = params.id as string;
    return HttpResponse.json(transitionedAdminMediaDto(id, 'published'), {
      status: 200,
    });
  }),

  http.post('*/admin/media/:id/unpublish', ({ request, params }) => {
    const authError = adminMediaAuthError(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const id = params.id as string;
    return HttpResponse.json(transitionedAdminMediaDto(id, 'unpublished'), {
      status: 200,
    });
  }),
];
