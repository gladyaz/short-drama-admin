import { describe, expect, it } from 'vitest';
import { deriveEpisodeTier, FREE_EPISODE_LIMIT } from './free-tier';

describe('deriveEpisodeTier', () => {
  it('treats episode 1 through FREE_EPISODE_LIMIT as free', () => {
    for (
      let episodeNumber = 1;
      episodeNumber <= FREE_EPISODE_LIMIT;
      episodeNumber += 1
    ) {
      expect(deriveEpisodeTier(episodeNumber)).toBe('free');
    }
  });

  it('treats any episode above FREE_EPISODE_LIMIT as premium', () => {
    expect(deriveEpisodeTier(FREE_EPISODE_LIMIT + 1)).toBe('premium');
    expect(deriveEpisodeTier(20)).toBe('premium');
  });
});
