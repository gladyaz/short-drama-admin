# Bulk import

`/bulk-import` ("Bulk Import" in the sidebar) imports many series and
episodes at once from one CSV plus a selection of local video files:
validation and registration (UI-1), then the real upload (UI-2) — prepare,
direct browser → R2 PUT, the existing complete-upload, and the existing
transcode pipeline. It never publishes, features or ranks anything, never
uploads posters, and never reads video bytes into memory. The backend
contract is `short-drama-backend`'s `docs/admin-api-contract.md` → "Admin
import batches" and "Bulk upload lifecycle".

## Wizard

1. **Metadata** — download the template, select the CSV (parsed locally).
2. **Media** — select video files and/or folders. Only `name`, `size` and
   the folder path are read.
3. **Validation** — local checks, then **Validate with server**: create or
   resume the batch, register series rows, register episode rows, then page
   through `GET .../items` for the server's classification.
4. **Upload** — the Ready gate (registration complete, no `invalid` series
   or episode row; warnings and `skipped_exists` never block), a short
   confirmation summary, then the upload run described below.

## CSV (one sheet, one row per episode)

`series_id, series_title, series_sort_order, poster_filename,
poster_size_bytes, episode_number, episode_title, caption, channel_name,
category, source_language, has_embedded_indonesian_subtitle, content_kind,
video_filename, video_size_bytes` — mapped 1:1 onto the backend V1
manifest (see `src/lib/bulk-import/csv-template.ts` for the mapping).

- Series details ride on episode rows and are merged per `series_id`: fill
  them once; repeated values must agree exactly.
- No `series_title` anywhere for a series → it is not in the manifest's
  series sheet; its episodes must target an existing series.
- A row with only series columns is a series-only row.
- `series_id` is used verbatim (spaces are a warning, never trimmed). Other
  text is NFC + trimmed, exactly as the backend normalizes it.
- `episode.sourceSizeBytes` is never read from the CSV: it is the matched
  file's `File.size`; `video_size_bytes` becomes `declaredSizeBytes`.

Local checks mirror the backend DTO bounds (`src/lib/bulk-import/contract.ts`).
Errors that would be a request-level 400 (or make the manifest
unrepresentable) are "must fix" and block sending; checks that predict a
backend row issue (missing file, duplicate episode, unsupported type, size
mismatch) are shown but left to the server, whose classification replaces
them once it answers.

## File matching

Case-sensitive basename match (after NFC). The same basename may belong to
several series: a file inside a folder named exactly like the row's series
ID (e.g. `drop/LOVE001/EP01.mp4`) wins; otherwise a file outside any series
folder is used only when it is the only file of that name and only one
series needs that name. Anything else is **ambiguous** and must be fixed by
the operator — the importer never guesses. Image files are posters and are
never matched to episodes (Bulk Import does not upload posters).

## Identity, rowRef and resume

- `manifestHash` = the backend's V1 algorithm, ported in
  `src/lib/bulk-import/manifest-hash.ts` and pinned by the backend's golden
  vector in `manifest-hash.test.ts`. It covers the matched file sizes.
- `rowRef` = canonical position (`canonicalSeriesRows` /
  `canonicalEpisodeRows`), never a CSV line. CSV lines are display only.
- Resume uses the backend identity, not browser storage: selecting the same
  CSV and the same files again reproduces the same hash, and
  `POST /admin/import-batches` returns the same batch (`200`). Completed
  sheets are skipped; anything else is resent — an identical resend is a
  server-side no-op. `File` handles cannot survive a reload, so after a
  reload the operator re-selects the files (the UI says so).

## Request pacing

Registration requests are chunked at ≤ 100 rows and ≤ 128 KB (the backend
body limit is 256 KB), at most 3 in flight, behind a token bucket (burst 30,
then 2/s ≈ 120/min, under the backend's app-wide 300/min/IP throttle).
Network errors, 429 and 5xx are retried twice (1 s, 3 s); 4xx are final.
A run that still fails keeps its batch; "Retry validation" resends safely.

## Upload (UI-2)

```
Ready gate → "Continue to upload" → confirmation → "Start upload"
  prepare-uploads (≤ 6 rows at a time, only as the job buffer runs low)
  → PUT File directly to the presigned R2 URL (≤ 3 at once, XhrUploadAdapter)
  → POST /admin/media/:mediaId/complete-upload (the existing route, reused)
  → backend transcode pipeline (processing → ready | failed)
  → GET .../progress (polled) and targeted GET .../items reads
  → POST .../retry for recovery, and for any row that already has a draft
```

- **Executor.** `src/lib/bulk-import/upload-session.ts` is a framework-free
  state machine (queues, maps, sets). Constants: `UPLOAD_CONCURRENCY = 3`,
  `PREPARE_GROUP_SIZE = 6`, `URL_SAFETY_MARGIN_MS = 2 min`.
- **Rolling prepare.** URLs are minted just in time, never for the whole
  batch, and never stored. A URL with less than 2 minutes left is replaced
  through `retry` (`upload_url_reissued`, same draft) before its PUT starts.
- **One Video per row.** Only rows without a draft are prepared. A row that
  already has one (a paused or interrupted upload, or an `awaiting_upload`
  row after a reload) is sent to `retry` for a fresh URL for the same draft.
  Bytes that already reached storage are only confirmed (complete-upload),
  never uploaded again.
- **File integrity.** Each row uploads only the File mapped to its canonical
  rowRef (UI-1's resolved match, or a re-selection matched by the same
  matcher), and only if its name and size still equal the registered row
  and the size the URL was signed for. The name/size check runs before a
  row is prepared (so a wrong or missing file never creates a draft) and
  again before its PUT.
- **complete-upload** is called once per successful PUT, with the
  instruction's `Content-Type` on the PUT. A lost answer, a 5xx or a repeat
  refusal (`INVALID_MEDIA_LIFECYCLE_TRANSITION`) is resolved by reading the
  row (one-row items page): already processing/ready/failed → done; still a
  draft → complete once more; otherwise "uploaded, not confirmed" with a
  Retry that confirms without re-uploading. A row is never re-prepared into
  a second Video.
- **Local vs server state.** Local executor states (queued, getting upload
  link, uploading, confirming, paused, failed) live only in memory. The
  server's derived `ingestionState` is authoritative; the table shows the
  freshest of the last items read and what this session learned from its
  own API answers.
- **Progress.** `GET .../progress` every 4 s while uploads run or videos
  process, every 15 s when idle, stopped once `ingestionComplete` with
  nothing active, paused while the tab is hidden. A failed poll backs off
  exponentially (up to 60 s) and shows "Status updates are delayed"; a 401
  stops polling. Row states are refreshed only for the rows on screen
  (≤ 3 item pages) when the summary changes, and the whole batch is
  re-read once when processing settles or on "Refresh status". A late,
  older read never overwrites a newer one.
  Byte progress (this browser's transfer) is shown separately from
  processing and sampled every 500 ms — XHR progress never re-renders the
  table, which shows 50 rows per page.
- **Retry.** "Retry failed" / "Retry selected" / per-row Retry: rows whose
  PUT succeeded are confirmed with complete-upload; every other failed row
  goes through `POST .../retry`, rolled like prepare (≤ 6 rows per request,
  only as the job buffer runs low), and the backend
  picks the action (`prepared`, `upload_url_reissued` → upload again with the
  same draft, `transcode_retried` → processing, `none`). Per-row errors stay
  on their rows; ready/processing rows are never retried.
- **Before Start.** Nothing is prepared or uploaded until the operator
  confirms "Start upload"; until then row actions are unavailable and say
  why. Rows without a matched File need re-selected media first.
- **Pause / offline.** "Pause uploads", the browser going offline, a
  connection dropped mid-PUT, a `429` or a `401` all pause the whole session
  (with the reason shown) instead of failing rows: scheduling stops, drafts
  stay, and rows waiting for a retry are parked. An operator pause or a lost
  connection also aborts the active PUTs; a `401`/`429` (an API refusal)
  lets PUTs already streaming to storage finish and be confirmed.
  "Resume uploads" (after signing in again, for a `401`) continues with
  fresh URLs for the same drafts. A network drop or `429` while confirming
  an upload pauses the same way; Resume confirms it without re-uploading.
  There is no destructive cancel.
- **Wizard lock.** While a run is in progress — running or paused — the CSV,
  the media selection and server validation are locked, so the run, its
  files and its `?batch=` URL are never torn down underneath it. A failed
  re-read of the batch keeps the last known rows on screen with a note.
- **Rate limits.** prepare + retry share the backend's 60/min/IP presign
  throttle; the session paces them at ~45/min. complete-upload calls are
  bounded by the 3 concurrent uploads.

## Reload and resume

The only thing that survives a reload is the batch id in the URL
(`/bulk-import?batch=<id>`). Reopening it loads the batch, its rows and its
progress from the server and shows exactly what is ready, processing,
failed or still to upload. Browser File handles cannot be persisted, so
rows that still need an upload show "File required — re-select media";
re-selecting files matches only those rows (by name and registered size).
Already processing/ready/skipped rows never need their files again. Nothing
else is stored: no manifest, presigned URL, token, key or file data.

## Not in this flow

Poster upload (`poster_filename` / `poster_size_bytes` stay CSV-declared
and are part of the manifest hash), publication, featuring/ranking, and
CSV/XLSX changes.
