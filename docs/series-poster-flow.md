# Series poster management (admin)

Status: **implemented and real**, against `short-drama-backend` @ `3190d93`.

This replaces `series-poster-contract-gap.md`, which documented the period when
the backend had no series-scoped upload route. That blocker is resolved: the
dashboard now uploads posters through the backend's verified contract, and no
part of the flow is faked.

## The contract this client codes against

| Step        | Call                                                                                                      | Notes                                                                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Presign  | `POST /admin/series/:id/cover` — `{ contentType, sizeBytes }` → `201 { upload: { url, key, expiresAt } }` | Key is entirely server-generated. Does **not** persist `coverImageKey`; it records the key as the series' private `pendingCoverImageKey`.               |
| 2. Transfer | `PUT <upload.url>` with the image bytes                                                                   | Direct browser → R2. The `Content-Type` header must equal the `contentType` declared at step 1, because the signature covers it.                        |
| 3. Complete | `POST /admin/series/:id/cover/complete` — `{ key }` → `200 SeriesWithCoverDto`                            | The only call that saves. The backend `HEAD`s the real object and re-checks existence, real content type, and real size before writing `coverImageKey`. |
| Remove      | `PATCH /admin/series/:id` — `{ coverImageKey: null }` → `200 SeriesDto`                                   | `null` explicitly clears; an omitted field means "unchanged".                                                                                           |
| Read        | `GET /admin/series`, `GET /admin/series/:id` → `SeriesWithCoverDto`                                       | Adds a signed `coverUrl` (or `null`), correctly including archived and episode-less series.                                                             |

Accepted types: `image/jpeg`, `image/png`, `image/webp`. Maximum: 10 MiB
(10,485,760 bytes), inclusive. Zero-byte files are invalid. The client mirrors
these in `src/lib/series/poster-file-validation.ts` purely so an invalid file is
rejected instantly and offline — the backend re-validates the declaration at
presign AND re-checks the real object at complete, so it stays authoritative.

## Saved vs pending

The saved poster (`series.coverUrl`) remains the authoritative, displayed state
until a replacement is fully verified. A locally selected file renders as a
`blob:` preview that is always labelled in words as not yet saved. If any step
fails, the saved poster is still what is saved, and the error copy says so
explicitly rather than leaving the admin guessing.

Because a failure at any step leaves `Series.coverImageKey` untouched by
contract, the UI never has to reconcile a half-applied change.

## Concurrency policy — Option A, single-flight by construction

While an upload is in flight the file input, Upload, Cancel, and Remove are all
disabled. A second selection therefore cannot start mid-flight, which makes the
client single-flight without any cancellation racing.

This does **not** make the backend's currency check redundant, and the client
still handles `409 SERIES_COVER_KEY_SUPERSEDED` explicitly — a second browser
tab, a reopened panel, or a retried request can still present a key that a
newer presign superseded. On that error the stale key is **discarded, never
replayed**, the saved poster stays authoritative, and the admin is told a newer
selection replaced the upload.

## Raw storage-key field: removed from the UI

`SeriesForm` used to expose a free-text `coverImageKey` input, because there was
no upload path. It is gone. Asking an operator to hand-type an opaque R2 key is
strictly worse now that a verified flow exists, and it could point a series at
an object that does not exist (the PATCH route does not verify the key). Backend
support for the field is untouched — this is a frontend UX decision only, and
the same route is still used, with an explicit `null`, to remove a poster.

## Create flow

A poster upload must target a series that already exists, so create mode shows a
short note directing the admin to create the series first and then reopen it. No
temporary id is invented, and a poster problem can never fail series creation,
because the two are separate transactions.

## Object URL lifecycle

Local previews use `URL.createObjectURL`. The URL is revoked when the selection
is replaced, cancelled, successfully saved, or the panel unmounts — implemented
as an effect cleanup keyed on the current preview URL, so there is exactly one
owner and no path that leaks.

## Known limitations

- **Orphaned objects.** Replacing a poster does not delete the previous R2
  object, and an abandoned upload (presigned, bytes PUT, complete never called)
  leaves an object with nothing referencing it. This is the backend contract's
  documented behavior; cleanup would need a separate sweep. The dashboard
  deliberately does not attempt any client-side deletion.
- **Content sniffing.** The backend verifies the `Content-Type` R2 reports, not
  the actual magic bytes, so bytes mislabelled as an allowed image type can
  pass. Documented backend gap, noted here so nobody assumes otherwise.
- **Progress.** Real `XMLHttpRequest.upload.onprogress` percentages are shown.
  Poster files are small, so progress usually jumps straight to 100%; nothing is
  simulated to make it look smoother.
