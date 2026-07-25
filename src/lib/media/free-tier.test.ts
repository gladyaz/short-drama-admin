import { describe, expect, it } from 'vitest';
import {
  deriveEpisodeTier,
  FREE_EPISODE_LIMIT,
  resolveAccessTier,
} from './free-tier';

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

describe('resolveAccessTier', () => {
  it('uses the real accessTierOverride when set to "premium", even for a low episode number', () => {
    expect(
      resolveAccessTier({ accessTierOverride: 'premium', episodeNumber: 1 }),
    ).toBe('premium');
  });

  it('uses the real accessTierOverride when set to "free", even for a high episode number', () => {
    expect(
      resolveAccessTier({ accessTierOverride: 'free', episodeNumber: 99 }),
    ).toBe('free');
  });

  it('falls back to the episodeNumber-derived tier when accessTierOverride is null', () => {
    expect(
      resolveAccessTier({
        accessTierOverride: null,
        episodeNumber: FREE_EPISODE_LIMIT + 1,
      }),
    ).toBe('premium');
    expect(
      resolveAccessTier({ accessTierOverride: null, episodeNumber: 1 }),
    ).toBe('free');
  });
});
