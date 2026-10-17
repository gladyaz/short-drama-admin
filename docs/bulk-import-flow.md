# Bulk import — UI-1 (validation stage)

`/bulk-import` ("Bulk Import" in the sidebar) registers many series and
episodes at once from one CSV plus a selection of local video files. UI-1
stops before uploading: it never calls `prepare-uploads`, `retry`,
`progress` or `complete-upload`, never PUTs to R2 and never reads video
bytes. The backend contract is `short-drama-backend`'s
`docs/admin-api-contract.md` → "Admin import batches".

## Wizard

1. **Metadata** — download the template, select the CSV (parsed locally).
2. **Media** — select video files and/or folders. Only `name`, `size` and
   the folder path are read.
3. **Validation** — local checks, then **Validate with server**: create or
   resume the batch, register series rows, register episode rows, then page
   through `GET .../items` for the server's classification.
4. **Ready** — the upload gate: registration complete and no `invalid`
   series/episode row. Warnings and `skipped_exists` do not block.
   "Continue to upload" is rendered but disabled until UI-2.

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
never matched to episodes (posters are not uploaded in UI-1).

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
