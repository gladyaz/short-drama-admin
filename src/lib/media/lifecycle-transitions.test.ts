import { describe, expect, it } from 'vitest';
import { availableRealTransition } from './lifecycle-transitions';

describe('availableRealTransition', () => {
  it('offers "publish" from ready', () => {
    expect(availableRealTransition('ready')).toBe('publish');
  });

  it('offers "publish" from unpublished', () => {
    expect(availableRealTransition('unpublished')).toBe('publish');
  });

  it('offers "unpublish" from published', () => {
    expect(availableRealTransition('published')).toBe('unpublish');
  });

  it('offers no real transition from draft (needs complete-upload first, out of scope)', () => {
    expect(availableRealTransition('draft')).toBeNull();
  });

  it('offers no real transition from failed (terminal state)', () => {
    expect(availableRealTransition('failed')).toBeNull();
  });

  it('offers no real transition for an unrecognized state', () => {
    expect(availableRealTransition('not-a-real-state')).toBeNull();
  });
});
