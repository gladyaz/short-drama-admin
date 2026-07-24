import type { AdminSeriesSummary } from './group-videos';

/** Sentinel category value meaning "no category filter applied". */
export const ALL_CATEGORIES = 'all';

/**
 * Purely client-side search + category filter over an already-grouped series
 * list — there is no backend search endpoint. `query` matches (case
 * -insensitively, substring) against either the derived series title or its
 * `seriesId`.
 */
export function filterSeries(
  series: readonly AdminSeriesSummary[],
  query: string,
  category: string,
): AdminSeriesSummary[] {
  const normalizedQuery = query.trim().toLowerCase();

  return series.filter((item) => {
    const matchesQuery =
      normalizedQuery.length === 0 ||
      item.title.toLowerCase().includes(normalizedQuery) ||
      item.id.toLowerCase().includes(normalizedQuery);
    const matchesCategory =
      category === ALL_CATEGORIES || item.category === category;
    return matchesQuery && matchesCategory;
  });
}
