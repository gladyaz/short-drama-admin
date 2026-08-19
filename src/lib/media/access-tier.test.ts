import { describe, expect, it } from 'vitest';
import * as accessTierModule from './access-tier';
import {
  EFFECTIVE_TIER_LABELS,
  OVERRIDE_DEFAULT_LABEL,
  OVERRIDE_FORCE_LABELS,
  overrideLabel,
} from './access-tier';

describe('access-tier presentation vocabulary', () => {
  it('labels the effective tiers as Free/Premium', () => {
    expect(EFFECTIVE_TIER_LABELS.free).toBe('Free');
    expect(EFFECTIVE_TIER_LABELS.premium).toBe('Premium');
  });

  it('labels a null override as "Default" — raw null never reaches the UI', () => {
    expect(overrideLabel(null)).toBe(OVERRIDE_DEFAULT_LABEL);
    expect(overrideLabel(null)).toBe('Default');
  });

  it('labels set overrides as "Force Free"/"Force Premium" — never plain Free/Premium, which would collide with the effective labels', () => {
    expect(overrideLabel('free')).toBe('Force Free');
    expect(overrideLabel('premium')).toBe('Force Premium');
    expect(overrideLabel('free')).toBe(OVERRIDE_FORCE_LABELS.free);
    expect(overrideLabel('premium')).toBe(OVERRIDE_FORCE_LABELS.premium);
  });

  it('exports no episode-number policy: the module only names states, it resolves nothing', () => {
    // The old free-tier.ts exposed FREE_EPISODE_LIMIT / deriveEpisodeTier /
    // resolveAccessTier — deleting that derivation is part of this contract.
    // If a tier-resolving export is ever re-added here, this exact-surface
    // assertion is the tripwire.
    expect(Object.keys(accessTierModule).sort()).toEqual([
      'EFFECTIVE_TIER_LABELS',
      'OVERRIDE_DEFAULT_LABEL',
      'OVERRIDE_FORCE_LABELS',
      'overrideLabel',
    ]);
  });
});
