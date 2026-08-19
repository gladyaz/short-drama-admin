import { http, HttpResponse } from 'msw';
import type { RequestHandler } from 'msw';
import type {
  AdminMediaDto,
  AdminRoleStatusDto,
  ApiErrorBody,
  AuthResponseDto,
  CreateMediaUploadResponseDto,
  SeriesWithCoverDto,
} from '../lib/api';

/**
 * MSW request handlers shared across the test suite, plus the fixed
 * fixture values individual tests assert against. Handlers respond purely
 * based on request content (credentials / bearer token / query params /
 * body), not mutable module state, so tests stay isolated from each other
 * without relying on handler ordering or `server.resetHandlers()` timing —
 * the `GET /admin/media` and `GET /admin/series` list handlers below apply
 * their real query-param filtering as a pure function over a fixed fixture
 * array, so filter behavior is genuinely exercised without any handler
 * needing to remember state across requests.
 *
 * Individual tests may still override a handler with `server.use(...)` for a
 * one-off case (e.g. a 500, a 409 conflict, or a sequenced response to prove
 * a list refetches after a mutation).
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

function seriesNotFound(): ApiErrorBody {
  return {
    statusCode: 404,
    code: 'SERIES_NOT_FOUND',
    message: 'Series not found',
  };
}

/**
 * Mirrors every `/admin/*` controller's `@UseGuards(JwtAuthGuard,
 * AdminGuard)` — every admin-guarded handler below calls this first so a
 * request without a valid admin bearer token gets the same 401/403 shape the
 * real backend would return. Returns `null` when the request is authorized.
 */
function requireAdminAuth(request: Request): ApiErrorBody | null {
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
 * Admin media (`GET/POST/PATCH /admin/media[...]`) — the real admin
 * inventory, used by the Episodes/Media page and "manage media by ID"
 * (Slice #4, work unit 11F-6). `ADMIN_MEDIA_LIST_FIXTURE` spans two
 * `seriesId`s, every lifecycle state, both tiers, and two categories so
 * `GET /admin/media`'s search/status/tier/category/seriesId filters (and
 * pagination) can be genuinely exercised through the rendered UI.
 * ------------------------------------------------------------------------- */

export const SERIES_ALPHA_ID = 'series-alpha';
export const SERIES_BETA_ID = 'series-beta';

/**
 * SIMULATED BACKEND policy — this mock server's stand-in for the backend's
 * authoritative `resolveAccessTier` (`EntitlementsService`, checkpoint
 * `3c72516`): the effective tier is the override when set, otherwise derived
 * from `episodeNumber` against the backend's own free-episode limit. It
 * exists ONLY so the mock can populate/recompute `AdminMediaDto.accessTier`
 * the way the real backend does — the UI under test never re-derives this
 * (it displays `accessTier` as-is), and no production module may import it.
 */
const SIMULATED_BACKEND_FREE_EPISODE_LIMIT = 5;

function resolveSimulatedAccessTier(
  accessTierOverride: AdminMediaDto['accessTierOverride'],
  episodeNumber: number,
): AdminMediaDto['accessTier'] {
  if (accessTierOverride !== null) {
    return accessTierOverride;
  }
  return episodeNumber <= SIMULATED_BACKEND_FREE_EPISODE_LIMIT
    ? 'free'
    : 'premium';
}

function adminMediaFixture(
  overrides: Partial<AdminMediaDto> &
    Pick<AdminMediaDto, 'id' | 'lifecycleState'>,
): AdminMediaDto {
  const merged = {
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
    accessTierOverride: 'free' as AdminMediaDto['accessTierOverride'],
    ...overrides,
  };
  return {
    ...merged,
    // Like the real backend, `accessTier` is always the resolved effective
    // value — an explicit `overrides.accessTier` wins only for tests that
    // deliberately simulate a diverged/changed backend default policy.
    accessTier:
      overrides.accessTier ??
      resolveSimulatedAccessTier(
        merged.accessTierOverride,
        merged.episodeNumber,
      ),
  };
}

export const ADMIN_MEDIA_READY_ID = 'media-ready-1';
export const ADMIN_MEDIA_PUBLISHED_ID = 'media-published-1';
export const ADMIN_MEDIA_DRAFT_ID = 'media-draft-1';
export const ADMIN_MEDIA_FAILED_ID = 'media-failed-1';
export const ADMIN_MEDIA_UNKNOWN_ID = 'media-does-not-exist';

const ADMIN_MEDIA_BY_ID: Record<string, AdminMediaDto> = {
  [ADMIN_MEDIA_READY_ID]: adminMediaFixture({
    id: ADMIN_MEDIA_READY_ID,
    lifecycleState: 'ready',
    objectStorageKey: 'media/media-ready-1/source.mp4',
    objectStorageVariant: 'source',
    durationSeconds: 120,
    width: 1080,
    height: 1920,
    accessTierOverride: 'premium',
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
 * The `GET /admin/media` inventory fixture (work unit 11F-6): 2 series, all
 * 5 lifecycle states, both tiers, 2 categories. Order matches the contract's
 * "deterministic, `sortOrder` then `id`" convention closely enough for
 * fixture purposes (declaration order below).
 */
export const ADMIN_MEDIA_LIST_FIXTURE: AdminMediaDto[] = [
  adminMediaFixture({
    id: 'video-alpha-1',
    seriesId: SERIES_ALPHA_ID,
    episodeNumber: 1,
    title: 'Alpha Beginnings',
    category: 'Romance',
    lifecycleState: 'published',
    accessTierOverride: 'free',
  }),
  adminMediaFixture({
    id: 'video-alpha-2',
    seriesId: SERIES_ALPHA_ID,
    episodeNumber: 2,
    title: 'Alpha Rising',
    category: 'Romance',
    lifecycleState: 'published',
    accessTierOverride: 'free',
  }),
  adminMediaFixture({
    id: 'video-alpha-6',
    seriesId: SERIES_ALPHA_ID,
    episodeNumber: 6,
    title: 'Alpha Vault',
    category: 'Romance',
    lifecycleState: 'published',
    accessTierOverride: 'premium',
  }),
  adminMediaFixture({
    id: 'video-alpha-draft',
    seriesId: SERIES_ALPHA_ID,
    episodeNumber: 7,
    title: 'Alpha Draft Cut',
    category: 'Romance',
    lifecycleState: 'draft',
    accessTierOverride: 'premium',
  }),
  adminMediaFixture({
    id: 'video-beta-1',
    seriesId: SERIES_BETA_ID,
    episodeNumber: 1,
    title: 'Beta Origins',
    category: 'Thriller',
    channelName: 'Channel B',
    lifecycleState: 'published',
    accessTierOverride: 'free',
  }),
  adminMediaFixture({
    id: 'video-beta-2',
    seriesId: SERIES_BETA_ID,
    episodeNumber: 2,
    title: 'Beta Endgame',
    category: 'Thriller',
    channelName: 'Channel B',
    lifecycleState: 'unpublished',
    accessTierOverride: 'free',
  }),
  adminMediaFixture({
    id: 'video-beta-failed',
    seriesId: SERIES_BETA_ID,
    episodeNumber: 9,
    title: 'Beta Lost Cut',
    category: 'Thriller',
    channelName: 'Channel B',
    lifecycleState: 'failed',
    accessTierOverride: 'premium',
  }),
];

/** Every fixture record (both the by-id and the list fixtures), keyed by id — used by the item-level routes below. */
const ALL_ADMIN_MEDIA_BY_ID: Record<string, AdminMediaDto> = {
  ...ADMIN_MEDIA_BY_ID,
  ...Object.fromEntries(
    ADMIN_MEDIA_LIST_FIXTURE.map((media) => [media.id, media]),
  ),
};

/**
 * Used by the two real transition routes for ids outside every known
 * fixture — synthesizes a plausible `AdminMediaDto` echoing the requested
 * lifecycle state, the same way the real backend would return the updated
 * row.
 */
function transitionedAdminMediaDto(
  id: string,
  lifecycleState: AdminMediaDto['lifecycleState'],
): AdminMediaDto {
  const known = ALL_ADMIN_MEDIA_BY_ID[id];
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
 * draft-create call used by the "New episode" upload flow (11C-A6, hardened
 * by 11L-A2/A3). Returns a synthesized `draft` `AdminMediaDto` (echoing the
 * submitted metadata, matching how the real backend's
 * `AdminMediaService.createUpload` behaves) plus a fixed presigned URL. As
 * of Slice 11L, `MOCK_PRESIGNED_UPLOAD_URL` below has its own `http.put`
 * handler (see the `handlers` array) that the real `XhrUploadAdapter`
 * genuinely PUTs to — tests that inject `MockUploadAdapter` still never
 * touch it, but the default adapter now does.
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
  sizeBytes?: number;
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

/* ---------------------------------------------------------------------------
 * Admin series (`GET/POST/PATCH /admin/series[...]`) — the real series
 * metadata CRUD (Slice #4, work unit 11F-6).
 * ------------------------------------------------------------------------- */

export const SERIES_ARCHIVED_ID = 'series-archived';

/**
 * Mirrors what `GET /admin/series` really returns at backend `3190d93`: a
 * `SeriesWithCoverDto`, i.e. `SeriesDto` PLUS a signed `coverUrl` (or `null`).
 * Omitting `coverUrl` here would make the mock quietly weaker than the real
 * contract and let a missing-field bug pass unnoticed.
 */
function seriesFixture(
  overrides: Partial<SeriesWithCoverDto> &
    Pick<SeriesWithCoverDto, 'id' | 'title'>,
): SeriesWithCoverDto {
  return {
    coverImageKey: null,
    coverUrl: null,
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

export const ADMIN_SERIES_FIXTURE: SeriesWithCoverDto[] = [
  seriesFixture({
    id: SERIES_ALPHA_ID,
    title: 'Alpha Beginnings',
    sortOrder: 0,
  }),
  seriesFixture({ id: SERIES_BETA_ID, title: 'Beta Origins', sortOrder: 1 }),
  seriesFixture({
    id: SERIES_ARCHIVED_ID,
    title: 'Gone But Not Forgotten',
    sortOrder: 2,
    archivedAt: '2026-06-01T00:00:00.000Z',
  }),
];

interface CreateSeriesRequestBody {
  id?: string;
  title?: string;
  coverImageKey?: string;
  sortOrder?: number;
}

interface UpdateSeriesRequestBody {
  title?: string;
  coverImageKey?: string;
  sortOrder?: number;
}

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

  http.post('*/admin/media', async ({ request }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const body = (await request.json()) as CreateMediaUploadRequestBody;
    return HttpResponse.json(createMediaUploadResponse(body), {
      status: 201,
    });
  }),

  /**
   * The direct-to-storage `PUT` a real `XhrUploadAdapter` issues (Slice
   * 11L) — NOT admin-guarded (a presigned URL carries its own,
   * signature-based authorization, exactly like the real R2 bucket this
   * stands in for), and deliberately its own handler rather than falling
   * through to the catch-all 404 `onUnhandledRequest: 'error'` would
   * otherwise raise: that failure mode is a *feature* here, since it proves
   * the adapter genuinely issued the PUT rather than skipping it. Individual
   * tests override this with `server.use(...)` to exercise a non-2xx/
   * network-failure response.
   */
  http.put(
    MOCK_PRESIGNED_UPLOAD_URL,
    () => new HttpResponse(null, { status: 200 }),
  ),

  /**
   * `POST /admin/media/:id/complete-upload` (work unit 11L-A2/A3): real
   * server-side verification in production, always succeeding here by
   * default (`draft -> ready`) — individual tests override this with
   * `server.use(...)` to exercise the `MEDIA_FILE_NOT_FOUND`/
   * `UPLOAD_SIZE_MISMATCH`/`UPLOAD_CONTENT_TYPE_MISMATCH` rejections, all of
   * which leave the record `draft` on the real backend.
   */
  http.post('*/admin/media/:id/complete-upload', ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const id = params.id as string;
    return HttpResponse.json(transitionedAdminMediaDto(id, 'ready'), {
      status: 200,
    });
  }),

  /**
   * The real inventory list (work unit 11F-6): applies `status`/`seriesId`/
   * `search`/`tier`/`category`/`page`/`pageSize` as a pure filter over
   * `ADMIN_MEDIA_LIST_FIXTURE`, mirroring the backend's own filter semantics
   * (search = substring across title/caption/channelName; the rest = exact
   * match) closely enough to exercise the real UI wiring end-to-end.
   */
  http.get('*/admin/media', ({ request }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }

    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const seriesId = url.searchParams.get('seriesId');
    const search = url.searchParams.get('search')?.trim().toLowerCase();
    const tier = url.searchParams.get('tier');
    const category = url.searchParams.get('category');
    const page = Number(url.searchParams.get('page') ?? '1') || 1;
    const pageSize = Number(url.searchParams.get('pageSize') ?? '20') || 20;

    let filtered = ADMIN_MEDIA_LIST_FIXTURE;
    if (status) {
      filtered = filtered.filter((media) => media.lifecycleState === status);
    }
    if (seriesId) {
      filtered = filtered.filter((media) => media.seriesId === seriesId);
    }
    if (search) {
      filtered = filtered.filter(
        (media) =>
          media.title.toLowerCase().includes(search) ||
          media.caption.toLowerCase().includes(search) ||
          media.channelName.toLowerCase().includes(search),
      );
    }
    if (tier) {
      filtered = filtered.filter((media) => media.accessTierOverride === tier);
    }
    if (category) {
      filtered = filtered.filter((media) => media.category === category);
    }

    const total = filtered.length;
    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize);

    return HttpResponse.json({ items, total, page, pageSize }, { status: 200 });
  }),

  http.get('*/admin/media/:id', ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const media = ALL_ADMIN_MEDIA_BY_ID[params.id as string];
    if (!media) {
      return HttpResponse.json(mediaNotFound(), { status: 404 });
    }
    return HttpResponse.json(media, { status: 200 });
  }),

  http.patch('*/admin/media/:id', async ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const existing = ALL_ADMIN_MEDIA_BY_ID[params.id as string];
    if (!existing) {
      return HttpResponse.json(mediaNotFound(), { status: 404 });
    }
    const body = (await request.json()) as Partial<AdminMediaDto>;
    return HttpResponse.json({ ...existing, ...body }, { status: 200 });
  }),

  http.patch('*/admin/media/:id/access-tier', async ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const existing = ALL_ADMIN_MEDIA_BY_ID[params.id as string];
    if (!existing) {
      return HttpResponse.json(mediaNotFound(), { status: 404 });
    }
    const body = (await request.json()) as {
      tier: 'free' | 'premium' | null;
    };
    // Like the real backend, the updated row reports BOTH the new override
    // and the re-resolved effective `accessTier` — the client must display
    // these returned values, never re-derive them.
    return HttpResponse.json(
      {
        ...existing,
        accessTierOverride: body.tier,
        accessTier: resolveSimulatedAccessTier(
          body.tier,
          existing.episodeNumber,
        ),
      },
      { status: 200 },
    );
  }),

  http.post('*/admin/media/:id/publish', ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const id = params.id as string;
    return HttpResponse.json(transitionedAdminMediaDto(id, 'published'), {
      status: 200,
    });
  }),

  http.post('*/admin/media/:id/unpublish', ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const id = params.id as string;
    return HttpResponse.json(transitionedAdminMediaDto(id, 'unpublished'), {
      status: 200,
    });
  }),

  http.get('*/admin/series', ({ request }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const url = new URL(request.url);
    const includeArchived = url.searchParams.get('includeArchived') === 'true';
    const items = includeArchived
      ? ADMIN_SERIES_FIXTURE
      : ADMIN_SERIES_FIXTURE.filter((series) => series.archivedAt === null);
    return HttpResponse.json(items, { status: 200 });
  }),

  http.get('*/admin/series/:id', ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const series = ADMIN_SERIES_FIXTURE.find((item) => item.id === params.id);
    if (!series) {
      return HttpResponse.json(seriesNotFound(), { status: 404 });
    }
    return HttpResponse.json(series, { status: 200 });
  }),

  http.post('*/admin/series', async ({ request }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const body = (await request.json()) as CreateSeriesRequestBody;
    const conflict = ADMIN_SERIES_FIXTURE.some((item) => item.id === body.id);
    if (conflict) {
      return HttpResponse.json(
        {
          statusCode: 409,
          code: 'SERIES_ALREADY_EXISTS',
          message: 'A series with this id already exists',
        },
        { status: 409 },
      );
    }
    const now = new Date().toISOString();
    return HttpResponse.json(
      seriesFixture({
        id: body.id ?? 'series-unknown',
        title: body.title ?? 'Untitled series',
        coverImageKey: body.coverImageKey ?? null,
        sortOrder: body.sortOrder ?? 0,
        createdAt: now,
        updatedAt: now,
      }),
      { status: 201 },
    );
  }),

  http.patch('*/admin/series/:id', async ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const series = ADMIN_SERIES_FIXTURE.find((item) => item.id === params.id);
    if (!series) {
      return HttpResponse.json(seriesNotFound(), { status: 404 });
    }
    const body = (await request.json()) as UpdateSeriesRequestBody;
    return HttpResponse.json(
      { ...series, ...body, updatedAt: new Date().toISOString() },
      { status: 200 },
    );
  }),

  http.post('*/admin/series/:id/archive', ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const series = ADMIN_SERIES_FIXTURE.find((item) => item.id === params.id);
    if (!series) {
      return HttpResponse.json(seriesNotFound(), { status: 404 });
    }
    return HttpResponse.json(
      { ...series, archivedAt: series.archivedAt ?? new Date().toISOString() },
      { status: 200 },
    );
  }),

  http.post('*/admin/series/:id/unarchive', ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const series = ADMIN_SERIES_FIXTURE.find((item) => item.id === params.id);
    if (!series) {
      return HttpResponse.json(seriesNotFound(), { status: 404 });
    }
    return HttpResponse.json({ ...series, archivedAt: null }, { status: 200 });
  }),

  /**
   * Default: the guarded hard delete succeeds (204). Individual tests
   * override this with `server.use(...)` to exercise the
   * `409 SERIES_HAS_PUBLISHED_EPISODES` refusal.
   */
  http.delete('*/admin/series/:id', ({ request, params }) => {
    const authError = requireAdminAuth(request);
    if (authError) {
      return HttpResponse.json(authError, { status: authError.statusCode });
    }
    const series = ADMIN_SERIES_FIXTURE.find((item) => item.id === params.id);
    if (!series) {
      return HttpResponse.json(seriesNotFound(), { status: 404 });
    }
    return new HttpResponse(null, { status: 204 });
  }),
];
