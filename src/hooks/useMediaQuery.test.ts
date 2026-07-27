import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setViewport } from '../test/matchMedia';
import { useMediaQuery } from './useMediaQuery';

/**
 * `useMediaQuery` (11C-R1 foundation for shell/nav breakpoint branching):
 * wraps `window.matchMedia`, reflecting the current match state on first
 * render and re-rendering on a (simulated, via `setViewport`) viewport
 * change.
 */
describe('useMediaQuery', () => {
  it('reflects the current match state on the very first render', () => {
    setViewport(1024);

    const { result } = renderHook(() => useMediaQuery('(min-width: 768px)'));

    expect(result.current).toBe(true);
  });

  it('returns false when the query does not match the current viewport', () => {
    setViewport(400);

    const { result } = renderHook(() => useMediaQuery('(min-width: 768px)'));

    expect(result.current).toBe(false);
  });

  it('updates when the simulated viewport changes after mount', () => {
    setViewport(400);
    const { result } = renderHook(() => useMediaQuery('(min-width: 768px)'));
    expect(result.current).toBe(false);

    act(() => {
      setViewport(1024);
    });

    expect(result.current).toBe(true);
  });

  it('defaults to false before any viewport has been simulated', () => {
    const { result } = renderHook(() => useMediaQuery('(min-width: 768px)'));

    expect(result.current).toBe(false);
  });
});

describe('useMediaQuery — matchMedia guard (11C-R6)', () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    // The shim is installed once, globally, in `vitest.setup.ts` (not
    // reinstalled per-test) — restore it explicitly so removing it here
    // doesn't leak into any later test in the suite.
    window.matchMedia = originalMatchMedia;
  });

  it('returns false, instead of throwing, when window.matchMedia is unavailable', () => {
    setViewport(1024);
    // Simulates a DOM environment that doesn't implement `matchMedia` at all
    // (e.g. an older/embedded WebView) — even though the current simulated
    // viewport would otherwise match, the guard must win and report `false`.
    // @ts-expect-error deliberately simulating a missing matchMedia API
    delete window.matchMedia;

    const { result } = renderHook(() => useMediaQuery('(min-width: 768px)'));

    expect(result.current).toBe(false);
  });

  it('does not throw on mount or unmount when window.matchMedia is unavailable', () => {
    // @ts-expect-error deliberately simulating a missing matchMedia API
    delete window.matchMedia;

    expect(() => {
      const { unmount } = renderHook(() => useMediaQuery('(min-width: 768px)'));
      unmount();
    }).not.toThrow();
  });
});
