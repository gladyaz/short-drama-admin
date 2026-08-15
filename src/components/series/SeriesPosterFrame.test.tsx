import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SeriesPosterFrame } from './SeriesPosterFrame';

/**
 * The frame renders whatever displayable URL it is handed — an authoritative
 * server `coverUrl` or a local `blob:` preview — inside a fixed 2:3 box.
 *
 * A note on the class-string assertions below: jsdom performs no layout, so
 * they cannot verify the rendered geometry — the real 2:3 ratio was measured
 * in a browser. What they DO pin is the three classes that ratio depends on,
 * `self-start` especially: without it a taller flex sibling makes the cross
 * size definite and silently overrides `aspect-ratio`. They are a guard
 * against removing a load-bearing class, not a proof of layout.
 */

const SIGNED_URL = 'https://storage.example/covers/alpha.jpg?signed=1';
const ALT = 'Poster for Alpha Beginnings';

function frameOf(container: HTMLElement): HTMLElement {
  return container.firstElementChild as HTMLElement;
}

describe('SeriesPosterFrame', () => {
  it('shows the branded placeholder, and no image, when there is no artwork', () => {
    const { container } = render(
      <SeriesPosterFrame imageUrl={null} alt={ALT} />,
    );

    expect(container.querySelector('img')).toBeNull();
    expect(frameOf(container)).toHaveAttribute('data-poster-state', 'empty');
  });

  it('renders the image, with series-identifying alt text, when artwork exists', () => {
    render(<SeriesPosterFrame imageUrl={SIGNED_URL} alt={ALT} />);

    const image = screen.getByRole('img', { name: ALT });
    expect(image).toHaveAttribute('src', SIGNED_URL);
    expect(image).toHaveClass('object-cover');
  });

  it('falls back to the placeholder when the image fails to load', () => {
    const { container } = render(
      <SeriesPosterFrame imageUrl={SIGNED_URL} alt={ALT} />,
    );

    fireEvent.error(container.querySelector('img')!);

    expect(container.querySelector('img')).toBeNull();
    expect(frameOf(container)).toHaveAttribute('data-poster-state', 'empty');
  });

  it('retries a NEW url after a previous one failed, rather than latching the fallback', () => {
    const { container, rerender } = render(
      <SeriesPosterFrame imageUrl={SIGNED_URL} alt={ALT} />,
    );
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();

    // A successful re-upload hands down a different URL; it must be attempted.
    rerender(<SeriesPosterFrame imageUrl={`${SIGNED_URL}&v=2`} alt={ALT} />);

    expect(container.querySelector('img')).not.toBeNull();
  });

  it('hides itself from assistive tech, and drops its alt text, when decorative', () => {
    const { container } = render(
      <SeriesPosterFrame imageUrl={SIGNED_URL} alt={ALT} decorative />,
    );

    expect(frameOf(container)).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('img', { name: ALT })).not.toBeInTheDocument();
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
  });

  it('keeps the same fixed 2:3, crop-not-stretch frame in both states', () => {
    const { container: empty } = render(
      <SeriesPosterFrame imageUrl={null} alt={ALT} />,
    );
    const { container: filled } = render(
      <SeriesPosterFrame imageUrl={SIGNED_URL} alt={ALT} />,
    );

    for (const frame of [frameOf(empty), frameOf(filled)]) {
      expect(frame.className).toContain('aspect-[2/3]');
      // Guards the browser-verified fix: without `self-start`, a taller flex
      // sibling makes the cross size definite and overrides `aspect-ratio`.
      expect(frame.className).toContain('self-start');
      expect(frame.className).toContain('overflow-hidden');
    }
  });

  it('renders a larger frame in the manage-poster panel than in the list', () => {
    const { container: thumb } = render(
      <SeriesPosterFrame imageUrl={null} alt={ALT} size="thumbnail" />,
    );
    const { container: panel } = render(
      <SeriesPosterFrame imageUrl={null} alt={ALT} size="panel" />,
    );

    expect(frameOf(thumb).className).toContain('w-16');
    expect(frameOf(panel).className).toContain('w-32');
  });
});
