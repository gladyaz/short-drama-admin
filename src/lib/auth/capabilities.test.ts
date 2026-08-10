import { describe, expect, it } from 'vitest';
import {
  ADMIN_ROLE,
  SOCIAL_MEDIA_OPERATOR_ROLE,
  can,
  type Action,
} from './capabilities';

/**
 * Full policy table for `can(action, role)` (11C-R5). This is the single
 * source of truth for which UI actions each role gets to see — see
 * `capabilities.ts`'s module doc for why this is dormant scaffolding, not a
 * real authorization boundary.
 */

const ALL_ACTIONS: readonly Action[] = [
  'series:create',
  'series:edit',
  'series:delete',
  'series:archive',
  'media:publish',
  'media:unpublish',
  'media:edit',
  'media:setTier',
  'media:upload',
];

const OPERATOR_ALLOWED: readonly Action[] = [
  'series:create',
  'series:edit',
  'media:publish',
  'media:unpublish',
  'media:edit',
  'media:setTier',
  'media:upload',
];

const OPERATOR_DENIED: readonly Action[] = ['series:delete', 'series:archive'];

describe('can (11C-R5 capability policy)', () => {
  describe(`"${ADMIN_ROLE}" role`, () => {
    it.each(ALL_ACTIONS)('grants %s', (action) => {
      expect(can(action, ADMIN_ROLE)).toBe(true);
    });
  });

  describe(`"${SOCIAL_MEDIA_OPERATOR_ROLE}" role`, () => {
    it.each(OPERATOR_ALLOWED)('grants the content-ops action %s', (action) => {
      expect(can(action, SOCIAL_MEDIA_OPERATOR_ROLE)).toBe(true);
    });

    it.each(OPERATOR_DENIED)(
      'denies the destructive/system-management action %s',
      (action) => {
        expect(can(action, SOCIAL_MEDIA_OPERATOR_ROLE)).toBe(false);
      },
    );

    it('covers every action exactly once between the allowed and denied lists', () => {
      expect([...OPERATOR_ALLOWED, ...OPERATOR_DENIED].sort()).toEqual(
        [...ALL_ACTIONS].sort(),
      );
    });
  });

  describe('unknown or missing roles — safe default', () => {
    it.each(ALL_ACTIONS)(
      'denies %s for an unrecognized role string',
      (action) => {
        expect(can(action, 'viewer')).toBe(false);
      },
    );

    it.each(ALL_ACTIONS)(
      'denies %s for a null role (unauthenticated/unresolved)',
      (action) => {
        expect(can(action, null)).toBe(false);
      },
    );

    it('denies every action for an empty-string role', () => {
      for (const action of ALL_ACTIONS) {
        expect(can(action, '')).toBe(false);
      }
    });
  });
});
