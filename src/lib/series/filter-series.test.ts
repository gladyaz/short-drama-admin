import { describe, expect, it } from 'vitest';
import type { AdminSeriesSummary } from './group-videos';
import { ALL_CATEGORIES, filterSeries } from './filter-series';

const SERIES: AdminSeriesSummary[] = [
  {
    id: 'series-alpha',
    title: 'Alpha Beginnings',
    category: 'Romance',
    channelName: 'Channel A',
    episodeCount: 3,
  },
  {
    id: 'series-beta',
    title: 'Beta Endgame',
    category: 'Thriller',
    channelName: 'Channel B',
    episodeCount: 2,
  },
];

describe('filterSeries', () => {
  it('returns every series when the query is empty and category is "all"', () => {
    expect(filterSeries(SERIES, '', ALL_CATEGORIES)).toHaveLength(2);
  });

  it('matches case-insensitively by title substring', () => {
    const result = filterSeries(SERIES, 'beginnings', ALL_CATEGORIES);
    expect(result).toEqual([SERIES[0]]);
  });

  it('matches by seriesId substring', () => {
    const result = filterSeries(SERIES, 'series-beta', ALL_CATEGORIES);
    expect(result).toEqual([SERIES[1]]);
  });

  it('narrows by category', () => {
    const result = filterSeries(SERIES, '', 'Thriller');
    expect(result).toEqual([SERIES[1]]);
  });

  it('applies both the query and the category filter together', () => {
    expect(filterSeries(SERIES, 'alpha', 'Thriller')).toEqual([]);
    expect(filterSeries(SERIES, 'alpha', 'Romance')).toEqual([SERIES[0]]);
  });

  it('returns an empty array when nothing matches', () => {
    expect(filterSeries(SERIES, 'no-such-series', ALL_CATEGORIES)).toEqual([]);
  });
});
