import { createElement } from 'react';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderAtWidth, setViewport } from './renderAtWidth';

describe('matchMedia shim / renderAtWidth', () => {
  it('defaults to matches: false for every query before any viewport is configured', () => {
    expect(window.matchMedia('(min-width: 768px)').matches).toBe(false);
    expect(window.matchMedia('(max-width: 767px)').matches).toBe(false);
  });

  it('flips a (min-width) query to matching once setViewport raises the width above it', () => {
    expect(window.matchMedia('(min-width: 768px)').matches).toBe(false);

    setViewport(1024);

    expect(window.matchMedia('(min-width: 768px)').matches).toBe(true);
  });

  it('flips a (max-width) query to non-matching once setViewport raises the width above it', () => {
    setViewport(320);
    expect(window.matchMedia('(max-width: 767px)').matches).toBe(true);

    setViewport(1024);

    expect(window.matchMedia('(max-width: 767px)').matches).toBe(false);
  });

  it('dispatches a change event to listeners already subscribed on a MediaQueryList when the viewport changes', () => {
    const mql = window.matchMedia('(min-width: 768px)');
    let lastMatches: boolean | undefined;
    mql.addEventListener('change', () => {
      lastMatches = mql.matches;
    });

    setViewport(1024);

    expect(lastMatches).toBe(true);
  });

  it('renderAtWidth configures the viewport before the first render, so a component reading matchMedia synchronously sees it immediately', () => {
    function Probe() {
      const isDesktop = window.matchMedia('(min-width: 768px)').matches;
      return createElement('span', null, isDesktop ? 'desktop' : 'phone');
    }

    renderAtWidth(createElement(Probe), 1024);
    expect(screen.getByText('desktop')).toBeInTheDocument();
  });
});
