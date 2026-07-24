import { describe, expect, it } from 'vitest';
import type { VideoResponseDto } from '../api';
import { ALL_CATEGORIES, filterEpisodes } from './filter-episodes';

function episode(
  overrides: Partial<VideoResponseDto> &
    Pick<
      VideoResponseDto,
      'id' | 'seriesId' | 'episodeNumber' | 'title' | 'category'
    >,
): VideoResponseDto {
  return {
    channelName: 'Test Channel',
    caption: 'Test caption',
    storageKey: 'videos/test.mp4',
    playbackUrl: 'https://cdn.example.test/videos/test.mp4',
    sourceLanguage: 'id',
    hasEmbeddedIndonesianSubtitle: true,
    likeCount: 0,
    ...overrides,
  };
}

const EPISODES: VideoResponseDto[] = [
  episode({
    id: 'video-alpha-1',
    seriesId: 'series-alpha',
    episodeNumber: 1,
    title: 'Alpha Beginnings',
    category: 'Romance',
  }),
  episode({
    id: 'video-beta-1',
    seriesId: 'series-beta',
    episodeNumber: 1,
    title: 'Beta Origins',
    category: 'Thriller',
  }),
];

describe('filterEpisodes', () => {
  it('returns every episode when the query is empty and category is "all"', () => {
    expect(filterEpisodes(EPISODES, '', ALL_CATEGORIES)).toHaveLength(2);
  });

  it('matches case-insensitively by title substring', () => {
    expect(filterEpisodes(EPISODES, 'beginnings', ALL_CATEGORIES)).toEqual([
      EPISODES[0],
    ]);
  });

  it('matches by the episode id substring', () => {
    expect(filterEpisodes(EPISODES, 'video-beta-1', ALL_CATEGORIES)).toEqual([
      EPISODES[1],
    ]);
  });

  it('matches by the seriesId substring', () => {
    expect(filterEpisodes(EPISODES, 'series-alpha', ALL_CATEGORIES)).toEqual([
      EPISODES[0],
    ]);
  });

  it('narrows by category', () => {
    expect(filterEpisodes(EPISODES, '', 'Thriller')).toEqual([EPISODES[1]]);
  });

  it('returns an empty array when nothing matches', () => {
    expect(filterEpisodes(EPISODES, 'no-such-episode', ALL_CATEGORIES)).toEqual(
      [],
    );
  });
});
