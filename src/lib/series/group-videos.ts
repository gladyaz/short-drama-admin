import type { VideoResponseDto } from '../api';

/**
 * A client-side derived view of a "series" — the backend has no series
 * entity (see `DECISIONS.md`); this is purely a grouping of
 * `GET /videos/feed` rows by `seriesId`. Because the feed only ever returns
 * `published` videos, `episodeCount` reflects published episodes only —
 * draft/unpublished/failed media are invisible to this client and are never
 * counted here.
 *
 * No `coverUrl` field: there is no series-level cover concept on the
 * backend, so the UI always renders a styled placeholder instead of
 * fabricating one from an episode thumbnail.
 */
export interface AdminSeriesSummary {
  id: string;
  title: string;
  category: string;
  channelName: string;
  episodeCount: number;
}

/**
 * The lowest-`episodeNumber` video in the group supplies the representative
 * title/category/channel — mirrors the mobile app's derivation in
 * `src/services/videos/series-service.ts` (`buildSeries`), so both clients
 * name a given series the same way from the same flat feed.
 */
function representativeVideo(
  videos: readonly VideoResponseDto[],
): VideoResponseDto {
  return videos.reduce((earliest, video) =>
    video.episodeNumber < earliest.episodeNumber ? video : earliest,
  );
}

/**
 * Groups a flat, published-only video list into series summaries, one per
 * distinct `seriesId`. Order follows first-occurrence of each `seriesId` in
 * `videos` (the feed's own order), not alphabetical or episode order.
 */
export function groupVideosIntoSeries(
  videos: readonly VideoResponseDto[],
): AdminSeriesSummary[] {
  const videosBySeriesId = new Map<string, VideoResponseDto[]>();

  for (const video of videos) {
    const existing = videosBySeriesId.get(video.seriesId);
    if (existing) {
      existing.push(video);
    } else {
      videosBySeriesId.set(video.seriesId, [video]);
    }
  }

  return Array.from(videosBySeriesId.entries()).map(
    ([seriesId, seriesVideos]) => {
      const representative = representativeVideo(seriesVideos);
      return {
        id: seriesId,
        title: representative.title,
        category: representative.category,
        channelName: representative.channelName,
        episodeCount: seriesVideos.length,
      };
    },
  );
}
