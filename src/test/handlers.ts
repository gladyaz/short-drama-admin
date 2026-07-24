import { http, HttpResponse } from 'msw';
import type { RequestHandler } from 'msw';
import type {
  AdminRoleStatusDto,
  ApiErrorBody,
  AuthResponseDto,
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

function videoFixture(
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

export const handlers: RequestHandler[] = [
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
];
