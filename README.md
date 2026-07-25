# short-drama-admin

The operator web dashboard for the short-drama platform (Phase 11C). This is
a **pure client** of the existing NestJS backend API: it holds **no database
credentials and no object-storage (R2) credentials**, and it never talks to
PostgreSQL or R2 directly. Everything it does goes through the backend's
admin-guarded HTTP API.

Status: credential-free slice, now wired against the **frozen** Slice #4
backend contract (see the control workspace's `DECISIONS.md`, "Phase 11
credential-independent endpoint slice: formal approval (ratify + expand) →
Slice #4", and `short-drama-backend/docs/admin-api-contract.md`). Series
management, the media inventory list (with search/status/tier/category
filters), metadata editing, and the per-episode Free/Premium override are all
REAL as of work unit 11F-6. Real R2 object storage does not exist yet — the
byte-upload transfer stays mocked, and the sections below are explicit about
what is genuinely wired versus still mocked/gated.

## Stack

- [Vite](https://vitejs.dev/) + [React 19](https://react.dev/)
- TypeScript in strict mode (`strict: true`, `noImplicitAny`,
  `noUncheckedIndexedAccess`, no unchecked non-null assertions)
- [React Router](https://reactrouter.com/) (`react-router-dom`)
- [Tailwind CSS](https://tailwindcss.com/) v4, themed with the mobile app's
  "Red Panda" visual tokens (dark-only: `#0D0D0F` background, `#18181B`
  surface, `#FF7A1A` primary, `#E23B3B` brand red, Plus Jakarta Sans)
- [TanStack Query](https://tanstack.com/query) for server-state/data fetching
- [Vitest](https://vitest.dev/) + [React Testing Library](https://testing-library.com/react)
  for tests
- [MSW](https://mswjs.io/) (Mock Service Worker) to mock the backend API in
  tests — no real backend is required to run the test suite

## Setup

```bash
npm install
cp .env.example .env   # then point VITE_API_BASE_URL at your running backend
```

### `.env` variables

| Variable | Default when unset | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | `''` (same-origin) | Base URL of the NestJS backend, e.g. `http://localhost:3000`. |
| `VITE_MAX_UPLOAD_BYTES` | `2147483648` (2 GiB) | Client-side max file size accepted by the episode upload file picker. Only guards file **selection** — see "What is mocked" below. |

No secret ever belongs in `.env` or the client bundle. The browser only ever
holds the signed-in admin's own JWTs and short-lived presigned URLs the
backend issues at request time.

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | Starts the Vite dev server (port 5173). Requires a running backend at `VITE_API_BASE_URL` for real login/data — see "Dev vs. test" below. |
| `npm run build` | `tsc --noEmit` then `vite build` (production bundle to `dist/`). |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | `eslint .`. |
| `npm run test` | `vitest run` — the full Vitest + React Testing Library + MSW suite. Does **not** need a backend running. |
| `npm run preview` | Serves the built `dist/` bundle locally. |
| `npm run format` | `prettier --write .`. |

### Dev vs. test

- **`npm run dev`** talks to a real backend over HTTP at `VITE_API_BASE_URL`.
  You need `short-drama-backend` running (with an admin-role user — see its
  `POST /dev/admin/grant-role` dev endpoint) to sign in and see real data.
- **`npm run test`** never touches a real backend. MSW (`src/test/server.ts`,
  `src/test/handlers.ts`) intercepts every `fetch` call in the test
  environment and returns fixture responses shaped exactly like the real
  backend's DTOs. This is why the test suite is fully self-contained and
  reproducible in CI with zero external dependencies.

## What is mocked, as of Slice #4 (work unit 11F-6)

- **The backend API itself, in tests only.** MSW (`src/test/handlers.ts`)
  serves every real route listed in "(a) Real backend calls" below with
  fixture data during `npm run test`. In `npm run dev` / `npm run build`,
  these are real HTTP calls to whatever backend `VITE_API_BASE_URL` points
  at.
- **The upload byte transfer, always.** `POST /admin/media` (draft-create) is
  a real, admin-guarded backend call that returns a genuine presigned upload
  URL — but the actual `PUT` of file bytes to that URL is performed by
  `MockUploadAdapter` (`src/lib/upload/upload-adapter.ts`), which simulates
  progress/cancel/retry/failure with `setTimeout` and **never calls `fetch`,
  never sends real bytes to the backend, and never sends real bytes to any
  object storage**. This is true in dev, test, and production builds alike —
  there is no real R2 bucket behind the presigned URL yet, so a real `PUT`
  would fail anyway. Nothing in this app ever calls `complete-upload`.
- **There is no real R2 / object storage integration anywhere in this repo.**
  No R2 credentials exist here, none are requested, and none are needed for
  anything this app currently does.

## Real vs. pending: what this dashboard actually calls

### (a) Real backend calls

These are genuine, typed HTTP calls to the real NestJS backend (mocked by
MSW only inside the test suite), wired against the frozen contract in
`short-drama-backend/docs/admin-api-contract.md`:

| Endpoint | Used by |
|---|---|
| `POST /auth/login` | Login form (`src/pages/LoginPage.tsx`) |
| `POST /auth/refresh` | Silent session restore on load + refresh-on-401 (`src/context/AuthProvider.tsx`, `src/lib/api/client.ts`) |
| `POST /auth/logout` | Logout control in the header |
| `GET /admin/whoami` | Admin-role gate after login (`src/routes/RequireAdmin.tsx`) — a non-admin token is rejected client-side from this, though the real enforcement is server-side |
| `GET /admin/series` | Series list (`src/pages/SeriesPage.tsx`), with the real `includeArchived` filter behind a "Show archived" toggle |
| `GET /admin/series/:id` | Typed client method (`src/lib/api/series.ts`'s `fetchSeriesById`) — not currently invoked by any UI surface (the list view carries everything a card needs) |
| `POST /admin/series` | "New series" form (`SeriesForm`) — surfaces `409 SERIES_ALREADY_EXISTS` inline on a duplicate id |
| `PATCH /admin/series/:id` | "Edit" on a series card (`SeriesForm`) |
| `POST /admin/series/:id/archive` / `.../unarchive` | Archive/Unarchive buttons on a series card (`SeriesCard`) |
| `DELETE /admin/series/:id` | Delete button (two-step in-place confirm) on a series card — surfaces `409 SERIES_HAS_PUBLISHED_EPISODES` inline rather than removing the card |
| `GET /admin/media` | Episode/Media inventory list (`src/pages/MediaPage.tsx`), across ALL lifecycle states, with real `search`/`status`/`tier`/`category`/`seriesId` filters and pagination |
| `GET /admin/media/:id` | "Manage media by ID" panel lookup |
| `PATCH /admin/media/:id` | "Edit metadata" form (`EpisodeMetadataForm`) — surfaces `409 DUPLICATE_EPISODE_NUMBER` inline |
| `PATCH /admin/media/:id/access-tier` | The per-episode Free/Premium/Default control in the inventory table (`AccessTierSelect`) |
| `POST /admin/media` | New-episode draft creation (returns a real draft record + presigned upload URL; the byte transfer that follows is mocked, see above) |
| `POST /admin/media/:id/publish` | Publish action (inventory table row + "Manage media by ID" panel) |
| `POST /admin/media/:id/unpublish` | Unpublish action (inventory table row + "Manage media by ID" panel) |

`GET /auth/me` and `GET /videos/feed` are implemented in the typed API layer
(`src/lib/api/auth.ts`, `src/lib/api/videos.ts`) but are not currently
invoked by any UI surface — session identity comes from the login/refresh
response and `GET /admin/whoami`, and the admin dashboard now sources catalog
data from the admin-guarded endpoints above instead of the public feed.

### (b) Still mocked / gated (visibly marked in the UI — never faked as real)

| UI surface | File(s) | Why it stays mocked |
|---|---|---|
| Byte upload transfer to the presigned URL | `src/lib/upload/upload-adapter.ts`, `src/components/media/EpisodeUploadForm.tsx` | Badged "Byte upload is simulated" (`ContractOnlyBadge`). `POST /admin/media` (draft-create) is real; the actual PUT of file bytes, `POST /admin/media/:id/complete-upload`, thumbnail ingestion, and live-stream cutover to R2 all require a real R2 bucket that does not exist in this credential-free slice (see the frozen contract's "Explicitly still GATED" section) |

Every other admin-dashboard surface listed in the Phase 11C proposal is now
wired to a real endpoint (a) above.

## Token strategy

- **Access token: kept in memory only** (`src/lib/auth/token-store.ts`), as a
  module-level variable. Never written to `localStorage`, `sessionStorage`,
  or any persistent store, and never logged.
- **Refresh token: `sessionStorage`** (never `localStorage`) — cleared when
  the browser tab closes, and explicitly on logout or a failed refresh.
- **Cleared on logout**: both the in-memory access token and the
  `sessionStorage` refresh token are wiped, and `POST /auth/logout` is called
  best-effort.
- **Refresh-on-401**: `apiFetch` (`src/lib/api/client.ts`) retries a request
  exactly once after a successful `POST /auth/refresh` on a 401; a failed
  refresh clears tokens and surfaces the original error rather than looping.
- **Tokens are never printed or logged** anywhere in this codebase.
- This is a pragmatic choice for a credential-free slice with no cookie
  support on the backend yet. **HttpOnly-cookie authentication is the
  preferred future production hardening** (removes the access token from
  JS-reachable memory/storage entirely) — it requires backend cookie support
  that does not exist yet, so it is not implemented in this slice.

## What unblocks once R2 is live

Once real Cloudflare R2 credentials/billing are active and the backend's
real object-storage wiring is in place (work units `11A-3`/`11B-3-real`,
still gated — see the frozen contract's "Explicitly still GATED" section):

- The upload byte transfer can be swapped from `MockUploadAdapter` to a real
  presigned-`PUT` adapter (the `UploadAdapter` interface in
  `src/lib/upload/upload-adapter.ts` is already the injectable seam for
  this — `EpisodeUploadForm` takes it as a prop).
- `POST /admin/media/:id/complete-upload` can be called once a real object
  has actually landed at the presigned key, moving a draft to `ready`.
- Cover/thumbnail image uploads (`POST /admin/media/:id/cover` /
  `.../thumbnail`) can be wired the same way once there's a real bucket
  behind their presigned URLs too.

Series management, the media inventory (search/status/tier/category
filters), metadata editing, and the per-episode Free/Premium override are
already real as of this slice (11F-6) — none of them are blocked on R2.
