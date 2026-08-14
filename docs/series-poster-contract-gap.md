# ADMIN POSTER UI BLOCKED BY BACKEND CONTRACT

Status: **blocked**. Audited against `short-drama-backend` @ `a895116` (master,
clean tree) and `short-drama-admin` @ `7fed774`.

The admin dashboard cannot implement Series poster **upload**, **preview**, or
**removal** today. All three depend on backend behavior that does not exist.
This document records what was verified in code, and the smallest backend
change that would unblock each piece.

Nothing in this repository fakes the missing behavior: there is no mock upload
adapter on a production path, no fabricated `coverUrl`, no invented storage
key, and no direct-to-R2 write from the browser using anything other than a
backend-issued presigned URL.

## What was verified

### 1. There is no series-scoped upload endpoint

`@Controller('admin/series')` (`src/series/series.controller.ts`) exposes
exactly:

| Method | Path                          |
| ------ | ----------------------------- |
| GET    | `/admin/series`               |
| GET    | `/admin/series/:id`           |
| POST   | `/admin/series`               |
| PATCH  | `/admin/series/:id`           |
| POST   | `/admin/series/:id/archive`   |
| POST   | `/admin/series/:id/unarchive` |
| DELETE | `/admin/series/:id`           |

No `POST /admin/series/:id/cover`. No presign route. A full sweep of every
`@Controller`/`@Get`/`@Post`/`@Patch`/`@Put`/`@Delete` in the backend confirms
the only image-presign routes anywhere are the two media ones below.

### 2. The existing image-upload endpoints are episode-scoped and mutate a `Video` row

`POST /admin/media/:id/cover` and `POST /admin/media/:id/thumbnail`
(`AdminMediaService.createAssetUpload`, `src/media/admin-media.service.ts`):

- call `findMediaOrThrow(id)` — `id` must be an existing **`Video`** row; a
  `seriesId` is not a media id, so this 404s (`VIDEO_NOT_FOUND`);
- mint the key from `buildCoverObjectKey(mediaId)` =
  `admin-media/{videoId}/cover` — namespaced to that video, not to a series;
- **write `coverImageKey` onto that `Video` row** (`prisma.video.update`)
  before returning.

Reusing these for a series poster would require nominating an arbitrary
episode and would silently overwrite that episode's own cover art with the
series poster. That is destructive mutation of unrelated data, so it was
rejected rather than implemented.

`POST /admin/media` cannot be used either: `CreateMediaUploadDto.contentType`
is constrained by `@IsIn(ALLOWED_UPLOAD_CONTENT_TYPES)` where
`ALLOWED_UPLOAD_CONTENT_TYPES = ['video/mp4']`, and it creates a `draft`
`Video` row.

`StorageService.putObject` is server-internal (used by `ThumbnailService`) and
is not reachable from any route.

### 3. The admin API exposes no signed URL for a series cover — preview is blocked too

`SeriesDto` (`src/series/series.types.ts`, returned by every `/admin/series`
route) carries `coverImageKey: string | null` — a raw R2 object key. It is
unusable in an `<img>` without credentials to sign it.

The signed `coverUrl` exists **only** on the public, unauthenticated
`SeriesPublicDto` (`GET /series` and `GET /series/:id`,
`PublicSeriesService.resolveCoverUrl`, which signs the key with
`createPresignedGetUrl`). That surface was rejected as an admin preview source
because it deliberately hides exactly the rows an admin needs to work on —
archived series, and series with zero `published` + `contentKind: "drama"`
episodes:

- `GET /series` (`PublicSeriesService.list`) silently **omits** them —
  `where: { archivedAt: null }`, then `.filter(({ episodes }) => episodes.length > 0)`;
- `GET /series/:id` (`PublicSeriesService.findById`) rejects them outright with
  `404 SERIES_NOT_FOUND`.

Either way an admin editing a draft or archived series would get no preview at
all, and the dashboard would depend on an unauthenticated endpoint for
authenticated work.

Nor is there an unsigned fallback: `StorageService.buildPublicUrl` is the only
unsigned-URL builder in the backend and it has **zero production callers**
(`OBJECT_STORAGE_PUBLIC_BASE_URL` is optional and unused), so no public CDN
URL-building convention exists to use instead.

### 4. Poster removal is not part of the contract

`UpdateSeriesDto.coverImageKey` is `@IsOptional() @IsString() @Length(1, 500)`
— typed `string | undefined`, never `null`. The frozen contract
(`short-drama-backend/docs/admin-api-contract.md`) documents it as "1–500 chars", with no clearing
semantics, and `series.service.spec.ts` has no test for clearing it.

Where this codebase genuinely supports a null-clear it says so explicitly:
`UpdateAccessTierDto` uses `@IsIn(['free', 'premium', null])` with a doc
comment spelling out that `null` clears the override. `UpdateSeriesDto` does
not.

`SeriesService.buildUpdateData` skips only `undefined`, so sending
`coverImageKey: null` may well clear the column in practice — but that is an
undocumented, untested side effect of `@IsOptional()`, not a contract. Per the
"implement Remove only if the backend explicitly supports it" rule, Remove
Poster is **not** implemented here.

## Answers to the Phase 0 contract questions

| #   | Question                              | Answer from code                                                                                                                       |
| --- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Field storing a Series cover          | `Series.coverImageKey` (`string \| null`), exposed as `SeriesDto.coverImageKey`                                                        |
| 2   | Endpoint that uploads an image        | **None for a series.** Only `POST /admin/media/:id/cover` / `:id/thumbnail`, both episode-scoped                                       |
| 3   | Upload style                          | Presigned `PUT` direct browser→R2 (`StorageService.createPresignedPutUrl`, 15 min) — but only for media, never for a series            |
| 4   | Upload endpoint return shape          | `MediaAssetUploadResponseDto` = `{ media: AdminMediaDto, upload: { url, key, expiresAt } }`                                            |
| 5   | Value `PATCH /admin/series/:id` needs | `{ coverImageKey: "<storage key>" }`, 1–500 chars                                                                                      |
| 6   | Can a cover be removed with `null`?   | **Not per the contract** — see §4                                                                                                      |
| 7   | Accepted image MIME types             | **Unconstrained.** `CreateMediaAssetUploadDto.contentType` is `@IsOptional() @IsString() @Length(1, 100)` — no image allow-list at all |
| 8   | Enforced max size                     | **None** on the image path. `MAX_UPLOAD_BYTES` (2147483647) applies only to `CreateMediaUploadDto.sizeBytes`, the video route          |
| 9   | Backend verifies image content/type?  | **No.** `complete-upload` verification (`UPLOAD_SIZE_MISMATCH`/`UPLOAD_CONTENT_TYPE_MISMATCH`) exists only for the video source object |
| 10  | Is the admin upload adapter real?     | **Real.** `XhrUploadAdapter` is the production default; `MockUploadAdapter` is test-only and never touches a network primitive         |

## Smallest backend change required

Three additive changes, no migration (the `Series.coverImageKey` column already
exists) and no new module wiring — `SeriesModule` already imports
`StorageModule`, so change 1 needs only `StorageService` injected into
`SeriesService` alongside its existing `PrismaService`:

1. **`POST /admin/series/:id/cover`** on the existing `SeriesController`
   (already guarded by `JwtAuthGuard` + `AdminGuard`). Body: a
   `CreateSeriesCoverUploadDto` with a **closed image MIME allow-list** — e.g.
   `@IsIn(['image/jpeg', 'image/png', 'image/webp'])` — plus a `sizeBytes`
   bound, mirroring how `CreateMediaUploadDto` narrowed
   `contentType`/`sizeBytes` for the video route in 11L-B2. It should 404
   `SERIES_NOT_FOUND` for an unknown id, mint `series/{seriesId}/cover` via
   `StorageService.createPresignedPutUrl`, and return
   `{ series: SeriesDto, upload: { url, key, expiresAt } }`.

   Note the deliberate contrast with `createAssetUpload`: it should **not**
   persist `coverImageKey` when issuing the URL. Persisting on issue is what
   makes the current media endpoint unusable atomically — the row claims a
   cover before any bytes exist. The admin should `PATCH` the key only after
   the `PUT` succeeds.

2. **A signed `coverUrl` on the admin read path** — add
   `coverUrl: string | null` to `SeriesDto` (or a sibling admin DTO), resolved
   exactly like `PublicSeriesService.resolveCoverUrl` does. Without this the
   dashboard cannot preview an **existing, server-side** poster at all. (A
   locally selected file could still be previewed with
   `URL.createObjectURL()` before upload, with no backend involvement — but
   that shows only what the admin just picked, never what the series
   currently has.)

3. **Explicit clear semantics for `coverImageKey`** — widen
   `UpdateSeriesDto.coverImageKey` to accept `null` explicitly (the
   `UpdateAccessTierDto` pattern), document it in `admin-api-contract.md`, and
   cover it with a `series.service.spec.ts` test. Only then can Remove Poster
   be implemented honestly.

### Related weakness in the existing media cover endpoint

Worth flagging to the backend owner while the above is being done, though it is
outside this dashboard's control and pre-dates this work: the current
`POST /admin/media/:id/cover` mints a presigned PUT with a caller-controlled,
unvalidated `Content-Type` (`CreateMediaAssetUploadDto.contentType` is any
1–100 character string, and may be omitted entirely) and with no size bound at
all — `createPresignedPutUrl` sets no `ContentLength` condition. An
admin-authenticated caller can therefore place arbitrary content of unbounded
size at `admin-media/{id}/cover`. The proposed series route should not copy
that shape; hence the closed MIME allow-list and `sizeBytes` bound in change 1.

Optionally, a `complete-upload`-style verification for the cover object (HEAD
the key, check content type and size) would give the same integrity guarantee
the video path already has, and would let the backend — not the browser — be
authoritative about what actually landed in the bucket.

## What this repository implements in the meantime

Only the parts that do not depend on the missing contract:

- `SeriesPosterFrame` — a stable **2:3 portrait** frame (matching the mobile
  Discover poster format) with a branded placeholder. It never renders a
  fabricated image and never distorts one.
- `SeriesCard` shows that frame per series, and states poster status in words
  (`Poster: Not set`, or the storage key), so status is never conveyed by
  color alone.
- `SeriesForm` labels the field `Poster / cover image key` and says plainly,
  via `aria-describedby`, that dashboard upload is unavailable and the key
  must already exist in storage.

Upload, replace, remove, and image preview remain unimplemented, by design,
until the backend changes above land.
