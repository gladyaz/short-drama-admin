import { describe, expect, it } from 'vitest';
import type { VideoResponseDto } from '../api';
import { groupVideosIntoSeries } from './group-videos';

function video(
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

describe('groupVideosIntoSeries', () => {
  it('groups a flat video list into one summary per distinct seriesId, with an accurate episode count', () => {
    const videos: VideoResponseDto[] = [
      video({
        id: 'v1',
        seriesId: 'series-a',
        episodeNumber: 1,
        title: 'A Ep1',
        category: 'Romance',
      }),
      video({
        id: 'v2',
        seriesId: 'series-a',
        episodeNumber: 2,
        title: 'A Ep2',
        category: 'Romance',
      }),
      video({
        id: 'v3',
        seriesId: 'series-b',
        episodeNumber: 1,
        title: 'B Ep1',
        category: 'Thriller',
      }),
    ];

    const result = groupVideosIntoSeries(videos);

    expect(result).toHaveLength(2);
    const seriesA = result.find((series) => series.id === 'series-a');
    const seriesB = result.find((series) => series.id === 'series-b');
    expect(seriesA?.episodeCount).toBe(2);
    expect(seriesB?.episodeCount).toBe(1);
  });

  it('derives the series title/category/channel from the lowest-episodeNumber video, regardless of input order', () => {
    const videos: VideoResponseDto[] = [
      video({
        id: 'v2',
        seriesId: 'series-a',
        episodeNumber: 2,
        title: 'Should not be used',
        category: 'Wrong category',
        channelName: 'Wrong channel',
      }),
      video({
        id: 'v1',
        seriesId: 'series-a',
        episodeNumber: 1,
        title: 'Representative Title',
        category: 'Romance',
        channelName: 'Real Channel',
      }),
    ];

    const [series] = groupVideosIntoSeries(videos);

    expect(series?.title).toBe('Representative Title');
    expect(series?.category).toBe('Romance');
    expect(series?.channelName).toBe('Real Channel');
  });

  it('returns an empty array for an empty feed', () => {
    expect(groupVideosIntoSeries([])).toEqual([]);
  });
});
