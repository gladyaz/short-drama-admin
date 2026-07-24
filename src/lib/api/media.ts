import { apiFetch } from './client';
import type { AdminMediaDto } from './types';

/**
 * Real, admin-guarded single-record media routes (11C-A5). There is NO
 * `GET /admin/media` list endpoint on the backend (see `DECISIONS.md`), so a
 * media record is only reachable here either by id (`fetchAdminMedia`, used
 * by the "manage media by ID" panel) or indirectly through the
 * published-only `GET /videos/feed` (`src/lib/api/videos.ts`, used by the
 * episode list). All three routes below require the bearer access token
 * already attached by `apiFetch`, and — like every backend route this repo
 * calls — the JSON request/response bodies are never logged.
 */

const HTTP_POST = 'POST';

export function fetchAdminMedia(id: string): Promise<AdminMediaDto> {
  return apiFetch<AdminMediaDto>(`/admin/media/${encodeURIComponent(id)}`);
}

/** `POST /admin/media/:id/publish` — valid from `ready` or `unpublished`. */
export function publishMedia(id: string): Promise<AdminMediaDto> {
  return apiFetch<AdminMediaDto>(
    `/admin/media/${encodeURIComponent(id)}/publish`,
    { method: HTTP_POST },
  );
}

/** `POST /admin/media/:id/unpublish` — valid from `published`. */
export function unpublishMedia(id: string): Promise<AdminMediaDto> {
  return apiFetch<AdminMediaDto>(
    `/admin/media/${encodeURIComponent(id)}/unpublish`,
    { method: HTTP_POST },
  );
}
