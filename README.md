# short-drama-admin

The operator web dashboard for the short-drama platform (Phase 11C). This is
a **pure client** of the existing NestJS backend API: it holds **no database
credentials and no static object-storage (R2) credentials** — it never talks
to PostgreSQL at all, and never holds an R2 key/secret. As of Slice 11L, the
browser **does** PUT episode file bytes directly to R2 (not through this
backend), but only ever using a short-lived, single-use presigned URL the
backend mints per upload and hands back in its response — this app never
sees, stores, or needs a standing R2 credential to do that. Everything else
goes through the backend's admin-guarded HTTP API.

Status: Series management, the media inventory list (with
search/status/tier/category filters), metadata editing, and the per-episode
Free/Premium override are all REAL as of work unit 11F-6. As of Slice 11L,
the "New episode" upload flow is REAL end to end too — real draft-create,
a real direct-to-R2 byte transfer, real server-side verification
(`complete-upload`), and real publish. The sections below are explicit about
what is genuinely wired versus what remains gated. As of the Phase 11C-R
Responsive-Mobile Hardening slice (11C-R0..R6), the dashboard is also fully
usable from mobile browsers — see "Responsive / mobile" below.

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

### Local dev: connecting to a real backend (CORS)

`npm run dev` serves this dashboard on **`http://localhost:5173`**. That is a
different origin than the backend's default **`http://localhost:3000`**, so
every real API call made while running `npm run dev` is cross-origin — this
repo talks to the backend directly over HTTP with no dev proxy, so the
backend's CORS allowlist is the thing that makes (or breaks) local dev:

1. Copy `.env.example` to `.env` (or `.env.local`, which Vite loads with
   higher priority and which is already gitignored — a convenient place for a
   machine-specific override that should never be committed) and confirm
   `VITE_API_BASE_URL=http://localhost:3000` (or wherever your backend
   instance actually listens).
2. On the backend, make sure `http://localhost:5173` is included in its
   `CORS_ORIGINS` env var (see `short-drama-backend/.env.example`). If it
   isn't, the browser blocks every request with a CORS error and you'll see
   failed `fetch`es in the devtools console even though the same request
   works fine from `curl` — that's the CORS preflight being rejected, not the
   backend being down.
3. Start the backend, then run `npm run dev` here and sign in with an
   admin-role account (see the backend's own docs for how a user is granted
   the admin role in your environment).

### `.env` variables

| Variable                | Default when unset                                                       | Purpose                                                                                                                                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_BASE_URL`     | `''` (same-origin)                                                       | Base URL of the NestJS backend, e.g. `http://localhost:3000`.                                                                                                                                                                                                                          |
| `VITE_MAX_UPLOAD_BYTES` | `2147483647` (2^31 - 1, matched to the backend's Postgres `Int` ceiling) | Client-side max file size accepted by the episode upload file picker. Clamped in code (`src/lib/media/file-validation.ts`) so a configured value can never exceed that ceiling. Only guards file **selection**, not the transfer itself, which is real — see "Real vs. pending" below. |

No secret ever belongs in `.env` or the client bundle. The browser only ever
holds the signed-in admin's own JWTs and short-lived presigned URLs the
backend issues at request time.

## Scripts

| Command             | Does                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`       | Starts the Vite dev server (port 5173). Requires a running backend at `VITE_API_BASE_URL` for real login/data — see "Dev vs. test" below. |
| `npm run build`     | `tsc --noEmit` then `vite build` (production bundle to `dist/`).                                                                          |
| `npm run typecheck` | `tsc --noEmit`.                                                                                                                           |
| `npm run lint`      | `eslint .`.                                                                                                                               |
| `npm run test`      | `vitest run` — the full Vitest + React Testing Library + MSW suite. Does **not** need a backend running.                                  |
| `npm run preview`   | Serves the built `dist/` bundle locally.                                                                                                  |
| `npm run format`    | `prettier --write .`.                                                                                                                     |

### Dev vs. test

- **`npm run dev`** talks to a real backend over HTTP at `VITE_API_BASE_URL`.
  You need `short-drama-backend` running (with an admin-role user — see its
  `POST /dev/admin/grant-role` dev endpoint) to sign in and see real data.
- **`npm run test`** never touches a real backend. MSW (`src/test/server.ts`,
  `src/test/handlers.ts`) intercepts every `fetch` call in the test
  environment and returns fixture responses shaped exactly like the real
  backend's DTOs. This is why the test suite is fully self-contained and
  reproducible in CI with zero external dependencies.

## What is mocked, as of Slice 11L

- **The backend API itself, in tests only.** MSW (`src/test/handlers.ts`)
  serves every real route listed in "(a) Real backend calls" below with
  fixture data during `npm run test`, including a dedicated `http.put`
  handler for the direct-to-R2 presigned URL. In `npm run dev` / `npm run
build`, these are real HTTP calls to whatever backend `VITE_API_BASE_URL`
  points at (and a real `PUT` to R2 for the byte transfer).
- **The upload byte transfer is REAL as of Slice 11L, in dev/production
  builds.** `POST /admin/media` (draft-create) is a real, admin-guarded
  backend call that returns a genuine presigned upload URL, and
  `XhrUploadAdapter` (`src/lib/upload/xhr-upload-adapter.ts`, the default
  adapter) genuinely `PUT`s the selected file straight from the browser to
  that URL — no proxy through this backend. `EpisodeUploadForm` then calls
  the real `POST /admin/media/:id/complete-upload` to verify it server-side
  before the record becomes `ready`, and the real `POST
/admin/media/:id/publish` once it is. `MockUploadAdapter`
  (`src/lib/upload/upload-adapter.ts`) still exists and is still used, but
  ONLY as an injectable seam for fast, deterministic tests
  (`EpisodeUploadForm`'s `uploadAdapter` prop) — it is never the default in
  `npm run dev` or a production build.
- **There is no static R2 credential (key/secret) anywhere in this repo,**
  and none is needed: every PUT uses a short-lived, single-use presigned URL
  the backend mints per upload. Cover/thumbnail image uploads (`POST
/admin/media/:id/cover` / `.../thumbnail`) are not wired to any UI surface
  yet — see "(b) Still mocked / gated" below.

## Real vs. pending: what this dashboard actually calls

### (a) Real backend calls

These are genuine, typed HTTP calls to the real NestJS backend (mocked by
MSW only inside the test suite), wired against the frozen contract in
`short-drama-backend/docs/admin-api-contract.md`:

| Endpoint                                           | Used by                                                                                                                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/login`                                 | Login form (`src/pages/LoginPage.tsx`)                                                                                                                                                                        |
| `POST /auth/refresh`                               | Silent session restore on load + refresh-on-401 (`src/context/AuthProvider.tsx`, `src/lib/api/client.ts`)                                                                                                     |
| `POST /auth/logout`                                | Logout control in the header                                                                                                                                                                                  |
| `GET /admin/whoami`                                | Admin-role gate after login (`src/routes/RequireAdmin.tsx`) — a non-admin token is rejected client-side from this, though the real enforcement is server-side                                                 |
| `GET /admin/series`                                | Series list (`src/pages/SeriesPage.tsx`), with the real `includeArchived` filter behind a "Show archived" toggle. Returns `SeriesWithCoverDto` — each row's signed `coverUrl` is what a card's poster renders |
| `GET /admin/series/:id`                            | Typed client method (`src/lib/api/series.ts`'s `fetchSeriesById`) — not currently invoked by any UI surface (the list view carries everything a card needs)                                                   |
| `POST /admin/series`                               | "New series" form (`SeriesForm`) — surfaces `409 SERIES_ALREADY_EXISTS` inline on a duplicate id                                                                                                              |
| `PATCH /admin/series/:id`                          | "Edit" on a series card (`SeriesForm`), and — with an explicit `{ coverImageKey: null }` — the "Remove poster" action in the poster panel                                                                     |
| `POST /admin/series/:id/cover`                     | Poster presign-init (`SeriesPosterManager`): declares the real MIME type + byte size and receives the server-generated key and presigned PUT URL. Persists nothing yet                                        |
| `POST /admin/series/:id/cover/complete`            | The only call that saves a poster — the backend HEAD-verifies the uploaded object before writing `coverImageKey`, and returns the series with a fresh signed `coverUrl`                                       |
| `POST /admin/series/:id/archive` / `.../unarchive` | Archive/Unarchive buttons on a series card (`SeriesCard`)                                                                                                                                                     |
| `DELETE /admin/series/:id`                         | Delete button (two-step in-place confirm) on a series card — surfaces `409 SERIES_HAS_PUBLISHED_EPISODES` inline rather than removing the card                                                                |
| `GET /admin/media`                                 | Episode/Media inventory list (`src/pages/MediaPage.tsx`), across ALL lifecycle states, with real `search`/`status`/`tier`/`category`/`seriesId` filters and pagination                                        |
| `GET /admin/media/:id`                             | "Manage media by ID" panel lookup                                                                                                                                                                             |
| `PATCH /admin/media/:id`                           | "Edit metadata" form (`EpisodeMetadataForm`) — surfaces `409 DUPLICATE_EPISODE_NUMBER` inline                                                                                                                 |
| `PATCH /admin/media/:id/access-tier`               | The per-episode Free/Premium/Default control in the inventory table (`AccessTierSelect`)                                                                                                                      |
| `POST /admin/media`                                | New-episode draft creation (returns a real draft record + presigned upload URL; `sizeBytes`/`contentType` sent as of Slice 11L)                                                                               |
| `POST /admin/media/:id/complete-upload`            | Called by `EpisodeUploadForm` once the real byte transfer finishes, to verify it server-side and advance `draft -> ready` (Slice 11L); reused unchanged by Bulk Import after each bulk PUT                    |
| `POST /admin/media/:id/publish`                    | Publish action (inventory table row, "Manage media by ID" panel, and `EpisodeUploadForm` once a draft is `ready`)                                                                                             |
| `POST /admin/media/:id/unpublish`                  | Unpublish action (inventory table row + "Manage media by ID" panel)                                                                                                                                           |
| `POST /admin/import-batches`                       | Bulk Import (`src/pages/BulkImportPage.tsx`): create (201) or resume (200) the batch for the CSV's manifest hash                                                                                              |
| `POST /admin/import-batches/:id/series`            | Bulk Import: registers the CSV's series rows (≤ 100 per request)                                                                                                                                              |
| `POST /admin/import-batches/:id/episodes`          | Bulk Import: registers the episode rows (≤ 100 per request), with each matched file's size                                                                                                                    |
| `GET /admin/import-batches/:id/items`              | Bulk Import: the server's classification of every row, paged by `nextAfterRowRef`                                                                                                                             |
| `GET /admin/import-batches/:id`                    | Bulk Import: reloads a batch from the `?batch=<id>` URL after a page refresh                                                                                                                                  |
| `POST /admin/import-batches/:id/prepare-uploads`   | Bulk Import upload: just-in-time drafts + presigned PUT URLs (≤ 6 rows at a time)                                                                                                                             |
| `GET /admin/import-batches/:id/progress`           | Bulk Import upload: polled batch summary (ingestion states, `ingestionComplete`)                                                                                                                              |
| `POST /admin/import-batches/:id/retry`             | Bulk Import upload: per-row recovery (fresh URL, prepare, transcode retry)                                                                                                                                    |

`GET /auth/me` and `GET /videos/feed` are implemented in the typed API layer
(`src/lib/api/auth.ts`, `src/lib/api/videos.ts`) but are not currently
invoked by any UI surface — session identity comes from the login/refresh
response and `GET /admin/whoami`, and the admin dashboard now sources catalog
data from the admin-guarded endpoints above instead of the public feed.

### (b) Still mocked / gated (visibly marked in the UI — never faked as real)

| UI surface                                     | File(s)                        | Why it stays mocked/gated                                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cover / thumbnail image upload                 | n/a — no UI surface exists yet | `POST /admin/media/:id/cover` / `.../thumbnail` are real backend routes but nothing in this dashboard calls them yet; a future slice would wire them the same way `EpisodeUploadForm` now wires the source video                                                                                |
| `SOCIAL_MEDIA_OPERATOR_ROLE` capability gating | `src/lib/auth/capabilities.ts` | Dormant UI scaffolding only (11C-R5). Not a real backend role — `AdminGuard` only ever grants `"admin"` today, and `RequireAdmin` still admits admins only. A functional operator role requires a separate backend work unit before this becomes reachable by a real, distinct non-admin caller |

Series poster management (upload / replace / remove) is REAL against the
backend cover contract — presign, direct-to-R2 PUT, then a server-verified
complete, with the saved poster staying authoritative until that verification
succeeds. It uses the same real `XhrUploadAdapter` as the episode flow, with
the image MIME type bound into the presigned signature. See
[`docs/series-poster-flow.md`](docs/series-poster-flow.md) for the full flow,
the concurrency policy, and its known limitations.

Bulk Import is REAL end to end for ingestion: it parses the CSV, matches
video files by metadata, registers the manifest (UI-1), then uploads each
episode with just-in-time `prepare-uploads`, a direct browser → R2 PUT
through the same `XhrUploadAdapter`, and the existing `complete-upload`,
with progress polling, retry, pause/resume and resume-after-reload via
`?batch=<id>` (UI-2). It never publishes anything and never uploads posters
— see [`docs/bulk-import-flow.md`](docs/bulk-import-flow.md).

The byte upload transfer (`src/lib/upload/xhr-upload-adapter.ts`,
`src/components/media/EpisodeUploadForm.tsx`) is REAL as of Slice 11L — see
"What is mocked" above. `MockUploadAdapter` (`src/lib/upload/upload-adapter.ts`)
remains in the codebase purely as an injectable test seam, never the default
in dev/production.

Every other admin-dashboard surface listed in the Phase 11C proposal is now
wired to a real endpoint (a) above. **Responsive/mobile hardening itself
(navigation, touch targets, safe-area handling, inventory/forms/filters
layout, mobile file selection UX) is DONE** as of 11C-R0..R6 — it is UI/UX
work on top of the endpoints above, not a new endpoint dependency, so it
doesn't change which calls are real vs. mocked.

## Responsive / mobile

Phase 11C-R (Responsive-Mobile Hardening, work units 11C-R0..R6) made the
admin dashboard fully usable from mobile browsers, so the Social Media
Operations team can operate it without a separate mobile admin app. This is
mobile-first web hardening of the existing React/Tailwind app, not a native
app or a separate mobile client.

- **Navigation.** `AppShell`/`Sidebar`/`Header` (`src/components/layout/`)
  render a persistent left sidebar from the `md` breakpoint (768px, Tailwind's
  unmodified default — see `src/components/layout/breakpoints.ts`), and an
  off-canvas drawer below it. The drawer has real dialog a11y: `role="dialog"`
  - `aria-modal`, focus moves into it on open, `Tab`/`Shift+Tab` are trapped
    inside it, and `Esc` closes it — all of that applies only below `md`; at
    `md`+ the sidebar renders as a static, non-dialog column, identical in
    substance to the pre-11C-R shell.
- **iOS safe-area handling.** `index.html`'s viewport meta tag sets
  `viewport-fit=cover`; `src/styles/global.css` defines `pt-safe`/`pr-safe`/
  `pb-safe`/`pl-safe`/`p-safe` utilities mapped to `env(safe-area-inset-*)`
  (falling back to `0px` on any non-notched device, so they never add
  unwanted padding elsewhere). `Header` and `AppShell`'s `<main>` apply these
  so header content and page content clear the iOS notch/home indicator and
  Android display cutouts.
- **Touch targets.** The shared `Button`/`IconButton` primitive
  (`src/components/ui/Button.tsx`) enforces a `min-h-11`/`min-w-11` (≥44px)
  minimum, matching WCAG 2.5.5. Every interactive control this slice touched
  (nav toggle, logout, form actions, row actions) goes through this
  primitive rather than a one-off styled `<button>`.
- **Media inventory.** `EpisodeList` (`src/components/media/EpisodeList.tsx`)
  renders a real `<table>` at `md`+ (unchanged from before this slice) and a
  stacked-card/list variant below `md`, so every row action stays reachable
  without sideways scrolling on a phone-width screen.
- **Forms.** `SeriesForm` and `EpisodeMetadataForm` lay out in a single
  column below `sm`. Their primary action row (Save/Cancel,
  Publish/Unpublish, Create draft/Cancel/Retry-upload), plus
  `EpisodeUploadForm`'s and `ManageMediaPanel`'s, are wrapped in the shared
  `FormActionBar` (`src/components/ui/FormActionBar.tsx`), which becomes a
  sticky, safe-area-padded bottom action bar on phone widths and stays in its
  normal inline position at `sm`/`md`+.
- **Filters/toolbars.** `MediaFiltersBar` and `SeriesFiltersBar` collapse
  behind a "Show filters" disclosure toggle below `md`; at `md`+ (and in any
  test that never picks a simulated viewport) they render expanded, exactly
  as before this slice.
- **Mobile file selection.** `EpisodeUploadForm`'s file input accepts
  `video/mp4,.mp4` with no `capture` attribute and no `multiple` attribute,
  so a phone browser offers its normal "Photos/Gallery" or "Files" picker
  sheet for a single MP4 rather than forcing the device camera. This changes
  how a file is _selected_; the byte transfer that follows is the real
  `XhrUploadAdapter` (see "What is mocked" above) on mobile and desktop
  alike — real bytes are sent straight to R2, never through the backend.
- **Role-aware UX scaffolding.** `src/lib/auth/capabilities.ts` exports
  `can(action, role)`, a single pure policy table, plus a `useCan` hook for
  components inside `AuthProvider`. Today the only role the real backend ever
  grants is `"admin"` (`GET /admin/whoami`), for which `can()` returns `true`
  for every action, so this is a zero-behavior-change addition in production.
  A second role, `SOCIAL_MEDIA_OPERATOR_ROLE` (`social_media_operator`), is
  defined and unit-tested in the same policy table but is **dormant** — it is
  not a real backend role yet. Critically: **`RequireAdmin`
  (`src/routes/RequireAdmin.tsx`) is untouched by this scaffolding and stays
  admin-only** (it still gates on `isAdmin`, i.e. `role === 'admin'`), and the
  backend's `AdminGuard` remains the actual enforcement boundary — hiding an
  action in the UI via `can()` is a UX convenience, never authorization. A
  functional, backend-verified operator role requires a separate backend work
  unit outside this admin-only slice's scope.
- **Testing approach.** jsdom applies no CSS at all, so a purely
  Tailwind-`md:`-class-driven show/hide can never be asserted from a test —
  every responsive branch above also branches in JS via `useMediaQuery`
  (`src/hooks/useMediaQuery.ts`), which wraps `window.matchMedia`. Tests
  drive it with a controllable `matchMedia` shim
  (`src/test/matchMedia.ts`, installed globally in `vitest.setup.ts`) and the
  `renderAtWidth`/`setViewport` helpers (`src/test/renderAtWidth.ts`) to
  simulate a given viewport width before/while rendering. This proves the
  JS-level branching logic and resulting DOM/a11y-tree shape at each
  breakpoint, but it is **not** a substitute for real-device QA — true visual
  layout, actual `env(safe-area-inset-*)` values, and real touch-target
  ergonomics can only be verified on a physical iOS/Android device or a
  browser's device emulation mode. `useMediaQuery` also degrades safely
  (returns `false`, skips its subscription) if `window.matchMedia` is ever
  unavailable, rather than throwing — see `src/hooks/useMediaQuery.ts`.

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

## R2 is live: what Slice 11L wired, and what's still gated

Real Cloudflare R2 credentials/billing are active and the backend's real
object-storage wiring is in place. As of Slice 11L:

- The upload byte transfer is the real `XhrUploadAdapter`
  (`src/lib/upload/xhr-upload-adapter.ts`) by default — a genuine
  presigned-`PUT` straight to R2 (`UploadAdapter`, the same injectable
  interface, still lets tests swap in `MockUploadAdapter`).
- `POST /admin/media/:id/complete-upload` is called once the real byte
  transfer finishes, verifying the uploaded object server-side (size +
  content-type, against what was declared at initiate) before moving the
  draft to `ready`.
- `POST /admin/media/:id/publish` is available, and used, once a draft
  reaches `ready`.

Still gated / out of this slice's scope:

- Cover/thumbnail image uploads (`POST /admin/media/:id/cover` /
  `.../thumbnail`) — real backend routes, but no UI surface calls them yet.
- Reissuing a presigned upload URL for an EXISTING draft — no such backend
  endpoint exists. If a draft's upload URL expires before the byte transfer
  finishes, `EpisodeUploadForm` cannot resume it (auto-retrying by
  reinitiating would send the same `(seriesId, episodeNumber)` as the
  still-existing draft and get rejected with `409
DUPLICATE_EPISODE_NUMBER`) — it surfaces a terminal message naming the
  stuck draft and instructing the operator to remove/renumber it and start a
  fresh upload.
- Bucket CORS is a one-time, human-applied Cloudflare dashboard setting, not
  something this repo configures.

Series management, the media inventory (search/status/tier/category
filters), metadata editing, and the per-episode Free/Premium override are
also real, unblocked on R2 from the start (work unit 11F-6).
