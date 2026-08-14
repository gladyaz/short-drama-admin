import { describe, expect, it } from 'vitest';
import { hasPosterArtwork } from './poster-state';

/**
 * This predicate is the single source of truth shared by `SeriesPosterFrame`
 * (which picks the placeholder state) and `SeriesCard` (which prints the
 * poster status in words). If the two ever disagreed, an admin would see a
 * frame reading "no poster" beside a blank-looking key.
 */

describe('hasPosterArtwork', () => {
  it('reports no artwork when the key is null', () => {
    expect(hasPosterArtwork(null)).toBe(false);
  });

  it('reports no artwork for an empty or whitespace-only key', () => {
    expect(hasPosterArtwork('')).toBe(false);
    expect(hasPosterArtwork('   ')).toBe(false);
    expect(hasPosterArtwork('\n\t')).toBe(false);
  });

  it('reports artwork for a real storage key', () => {
    expect(hasPosterArtwork('covers/series-104.jpg')).toBe(true);
  });

  it('reports artwork for a key with surrounding whitespace', () => {
    expect(hasPosterArtwork('  covers/series-104.jpg  ')).toBe(true);
  });
});
