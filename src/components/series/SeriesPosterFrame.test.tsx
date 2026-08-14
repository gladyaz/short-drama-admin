import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SeriesPosterFrame } from './SeriesPosterFrame';

/**
 * The poster frame is the one piece of the Series poster feature that does NOT
 * depend on the missing backend upload contract (see
 * `docs/series-poster-contract-gap.md`).
 *
 * Two things are worth pinning here, and they are both real behavior rather
 * than restatements of the source: the frame never renders an image (the admin
 * API exposes only an opaque `coverImageKey`, never a signed URL), and its two
 * states differ by more than color.
 *
 * Deliberately NOT asserted here: the rendered 2:3 geometry. jsdom performs no
 * layout, so any such assertion could only re-read the class string this
 * component writes. The ratio is a browser-level concern.
 */

function frameOf(container: HTMLElement): HTMLElement {
  return container.firstElementChild as HTMLElement;
}

describe('SeriesPosterFrame', () => {
  it('never renders an <img>, in either state — a storage key is not a URL', () => {
    const { container: empty } = render(
      <SeriesPosterFrame coverImageKey={null} />,
    );
    const { container: set } = render(
      <SeriesPosterFrame coverImageKey="covers/series-104.jpg" />,
    );

    expect(empty.querySelector('img')).toBeNull();
    expect(set.querySelector('img')).toBeNull();
  });

  it('marks the empty and set states distinctly', () => {
    const { container: empty } = render(
      <SeriesPosterFrame coverImageKey={null} />,
    );
    const { container: set } = render(
      <SeriesPosterFrame coverImageKey="covers/series-104.jpg" />,
    );

    expect(frameOf(empty)).toHaveAttribute('data-poster-state', 'empty');
    expect(frameOf(set)).toHaveAttribute('data-poster-state', 'set');
  });

  it('distinguishes the two states by glyph, not by color alone', () => {
    const { container: empty } = render(
      <SeriesPosterFrame coverImageKey={null} />,
    );
    const { container: set } = render(
      <SeriesPosterFrame coverImageKey="covers/series-104.jpg" />,
    );

    // The empty state adds a slash stroke across the image glyph, so the
    // states remain separable without perceiving hue.
    const emptyStrokes = empty.querySelectorAll('svg path').length;
    const setStrokes = set.querySelectorAll('svg path').length;
    expect(emptyStrokes).toBeGreaterThan(setStrokes);
  });

  it('treats a whitespace-only cover key as no poster', () => {
    const { container } = render(<SeriesPosterFrame coverImageKey="   " />);

    expect(frameOf(container)).toHaveAttribute('data-poster-state', 'empty');
  });

  it('is hidden from assistive tech, since SeriesCard states poster status in words', () => {
    const { container } = render(<SeriesPosterFrame coverImageKey={null} />);

    expect(frameOf(container)).toHaveAttribute('aria-hidden', 'true');
  });
});
