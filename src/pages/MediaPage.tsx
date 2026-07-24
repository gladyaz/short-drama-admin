/**
 * Placeholder route (11C-A3). Episode / media management — coming in
 * 11C-A5, built on the real `POST /admin/media`,
 * `POST /admin/media/:id/complete-upload|publish|unpublish|cover|thumbnail`
 * endpoints. The presigned-upload byte transfer will use a mock upload
 * adapter (progress/retry/cancel) — never a real `PUT` to object storage.
 */
export default function MediaPage() {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-bold text-text">Episodes / Media</h1>
      <p className="max-w-2xl text-sm text-text-secondary">
        Episode / media management — coming in 11C-A5. Uploads will use a mock
        upload adapter; there is no admin media-list endpoint yet.
      </p>
    </div>
  );
}
