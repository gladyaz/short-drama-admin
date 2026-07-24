import type { VideoResponseDto } from '../api';
import { ALL_CATEGORIES } from '../series/filter-series';

export { ALL_CATEGORIES };

/**
 * Purely client-side search + category filter over the flat, published-only
 * episode list from `GET /videos/feed` — there is no backend search
 * endpoint. `query` matches (case-insensitively, substring) against the
 * episode title, its own id, or its `seriesId`. Mirrors
 * `src/lib/series/filter-series.ts`'s approach (11C-A4), applied to the flat
 * per-episode list instead of the series grouping.
 */
export function filterEpisodes(
  episodes: readonly VideoResponseDto[],
  query: string,
  category: string,
): VideoResponseDto[] {
  const normalizedQuery = query.trim().toLowerCase();

  return episodes.filter((episode) => {
    const matchesQuery =
      normalizedQuery.length === 0 ||
      episode.title.toLowerCase().includes(normalizedQuery) ||
      episode.id.toLowerCase().includes(normalizedQuery) ||
      episode.seriesId.toLowerCase().includes(normalizedQuery);
    const matchesCategory =
      category === ALL_CATEGORIES || episode.category === category;
    return matchesQuery && matchesCategory;
  });
}
