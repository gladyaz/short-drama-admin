import { apiFetch } from './client';
import type { VideoResponseDto } from './types';

/**
 * `GET /videos/feed` — the public, published-only video feed. Real and
 * unauthenticated. As of Slice #4 (work unit 11F-6), the admin Series and
 * Media/Episode pages source their data from the admin-guarded
 * `GET /admin/series` and `GET /admin/media` endpoints instead (both return
 * ALL lifecycle states, not just `published`), so nothing in this admin
 * dashboard's UI currently calls this function — it is kept, typed and real,
 * as the public feed contract, matching how `GET /auth/me` is documented as
 * implemented-but-not-currently-invoked.
 */
export function fetchVideoFeed(): Promise<VideoResponseDto[]> {
  return apiFetch<VideoResponseDto[]>('/videos/feed');
}
