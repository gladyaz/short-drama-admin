# short-drama-admin

The operator web dashboard for the short-drama platform (Phase 11C). This is
a **pure client** of the existing NestJS backend API: it holds **no database
credentials and no object-storage (R2) credentials**, and it never talks to
PostgreSQL or R2 directly. Everything it does goes through the backend's
admin-guarded HTTP API.

Status: credential-free slice (see `DECISIONS.md` in the control workspace,
"Phase 11 credential-independent Slice #2 approved"). Real R2 storage and
several admin-only backend endpoints do not exist yet — the sections below
are explicit about what is genuinely wired versus badged/contract-only.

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

## What is mocked in this credential-free slice

- **The backend API itself, in tests only.** MSW serves `POST
  /auth/login|refresh|logout`, `GET /auth/me`, `GET /admin/whoami`, `GET
  /videos/feed`, `GET /admin/media/:id`, `POST /admin/media`, and `POST
  /admin/media/:id/publish|unpublish` with fixture data during `npm run
  test`. In `npm run dev` / `npm run build`, these are real HTTP calls to
  whatever backend `VITE_API_BASE_URL` points at.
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
MSW only inside the test suite):

| Endpoint | Used by |
|---|---|
| `POST /auth/login` | Login form (`src/pages/LoginPage.tsx`) |
| `POST /auth/refresh` | Silent session restore on load + refresh-on-401 (`src/context/AuthProvider.tsx`, `src/lib/api/client.ts`) |
| `POST /auth/logout` | Logout control in the header |
| `GET /admin/whoami` | Admin-role gate after login (`src/routes/RequireAdmin.tsx`) — a non-admin token is rejected client-side from this, though the real enforcement is server-side |
| `GET /videos/feed` | Series list (grouped client-side by `seriesId`) and Episode/Media list — the only real source of catalog data available |
| `GET /admin/media/:id` | "Manage media by ID" panel lookup |
| `POST /admin/media` | New-episode draft creation (returns a real draft record + presigned upload URL; the byte transfer that follows is mocked, see above) |
| `POST /admin/media/:id/publish` | Publish action ("Manage media by ID" panel) |
| `POST /admin/media/:id/unpublish` | Unpublish action (episode list row + "Manage media by ID" panel) |

`GET /auth/me` is implemented in the typed API layer's contract but is not
currently invoked by any UI surface in this slice (session identity comes
from the login/refresh response and `GET /admin/whoami`).

### (b) Badged, contract-only UI (backend endpoint does not exist yet)

Every surface below renders a visible "pending backend endpoint" badge
(`src/components/ContractOnlyBadge.tsx`), keeps its submit control disabled
or its handler a guaranteed no-op/rejection, and **never** issues a network
request or fabricates a success state — verified by tests that submit the
form directly (bypassing the disabled button) and assert `fetch` was never
called.

| UI surface | File(s) | Needs this future backend endpoint |
|---|---|---|
| Series create/edit form | `src/components/series/SeriesForm.tsx`, `src/lib/api/series.ts` | `POST /admin/series`, `PATCH /admin/series/:id` (no series entity exists on the backend at all) |
| Full admin media inventory list | (no such page exists; "Manage media by ID" is a by-id lookup only) | `GET /admin/media` (a list endpoint) |
| Episode metadata edit form | `src/components/media/EpisodeMetadataForm.tsx`, `src/lib/api/media-metadata.ts` | `PATCH /admin/media/:id` (metadata) |
| Per-episode Free/Premium override | `src/lib/media/free-tier.ts`, `src/components/media/TierBadge.tsx` | No endpoint — the Free/Premium badge is a **read-only, derived, display-only** mirror of the backend's `FREE_EPISODE_LIMIT` constant (episodes 1-5 free); there is no admin override endpoint, and this UI never attempts to write one |
| Real presigned byte upload / `complete-upload` | `src/lib/upload/upload-adapter.ts`, `src/components/media/EpisodeUploadForm.tsx` | Requires a real R2 bucket behind the presigned URL `POST /admin/media` already returns, then `POST /admin/media/:id/complete-upload` |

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
real object-storage wiring is in place (see `DECISIONS.md`, "Phase 11...
Slice #2", the "still gated / NOT in this slice" list):

- The upload byte transfer can be swapped from `MockUploadAdapter` to a real
  presigned-`PUT` adapter (the `UploadAdapter` interface in
  `src/lib/upload/upload-adapter.ts` is already the injectable seam for
  this — `EpisodeUploadForm` takes it as a prop).
- `POST /admin/media/:id/complete-upload` can be called once a real object
  has actually landed at the presigned key, moving a draft to `ready`.
- The remaining badged surfaces (series CRUD, an admin media inventory list,
  metadata `PATCH`, per-episode Free/Premium override) can be wired to real
  endpoints once those endpoints are built on the backend — each already has
  a typed, swap-ready seam in `src/lib/api/` (`series.ts`,
  `media-metadata.ts`) ready to have its rejecting stub body replaced with a
  real `apiFetch` call.

None of the above is done in this slice — this section describes what
becomes possible next, not what exists today.
