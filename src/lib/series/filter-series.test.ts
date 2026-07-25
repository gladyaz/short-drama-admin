import { describe, expect, it } from 'vitest';
import type { SeriesDto } from '../api';
import { filterSeries } from './filter-series';

function series(
  overrides: Partial<SeriesDto> & Pick<SeriesDto, 'id' | 'title'>,
): SeriesDto {
  return {
    coverImageKey: null,
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

const SERIES: SeriesDto[] = [
  series({ id: 'series-alpha', title: 'Alpha Beginnings' }),
  series({ id: 'series-beta', title: 'Beta Endgame' }),
];

describe('filterSeries', () => {
  it('returns every series when the query is empty', () => {
    expect(filterSeries(SERIES, '')).toHaveLength(2);
  });

  it('matches case-insensitively by title substring', () => {
    expect(filterSeries(SERIES, 'beginnings')).toEqual([SERIES[0]]);
  });

  it('matches by id substring', () => {
    expect(filterSeries(SERIES, 'series-beta')).toEqual([SERIES[1]]);
  });

  it('returns an empty array when nothing matches', () => {
    expect(filterSeries(SERIES, 'no-such-series')).toEqual([]);
  });

  it('trims surrounding whitespace before matching', () => {
    expect(filterSeries(SERIES, '  alpha  ')).toEqual([SERIES[0]]);
  });
});
