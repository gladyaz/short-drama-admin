import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
