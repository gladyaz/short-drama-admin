import { apiFetch } from './client';
import type { VideoResponseDto } from './types';

/**
 * `GET /videos/feed` — the public, published-only video feed. This is the
 * ONLY real source of catalog data available to the admin dashboard until a
 * dedicated admin media-list endpoint exists (see `DECISIONS.md`, Phase 11
 * credential-independent Slice #2). Series management (11C-A4) groups this
 * flat list client-side by `seriesId`; there is no series entity or
 * series-list endpoint on the backend.
 */
export function fetchVideoFeed(): Promise<VideoResponseDto[]> {
  return apiFetch<VideoResponseDto[]>('/videos/feed');
}
