import type { SeriesDto } from '../api';

/**
 * Purely client-side text search over the real `GET /admin/series` list —
 * there is no `search` query param on that endpoint (see the frozen
 * contract), so this stays client-side, matching (case-insensitively,
 * substring) against either the series title or its id. `SeriesDto` has no
 * `category` field (unlike the old client-derived `AdminSeriesSummary`), so
 * there is no category filter here.
 */
export function filterSeries<T extends SeriesDto>(
  series: readonly T[],
  query: string,
): T[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return [...series];
  }

  return series.filter(
    (item) =>
      item.title.toLowerCase().includes(normalizedQuery) ||
      item.id.toLowerCase().includes(normalizedQuery),
  );
}
