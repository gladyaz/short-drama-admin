import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AdminMediaDto } from '../../lib/api';
import { renderAtWidth } from '../../test/renderAtWidth';
import { EpisodeList, type EpisodeListProps } from './EpisodeList';

const DESKTOP_WIDTH = 1024;
const PHONE_WIDTH = 375;

/**
 * Effective access vs. override policy (backend checkpoint `3c72516`):
 * the badge ("Effective access") must ALWAYS show the backend-resolved
 * `AdminMediaDto.accessTier` as-is, and the select ("Access override") must
 * expose exactly the three backend states — Default (`null`), Force Free,
 * Force Premium. Several fixtures below deliberately contradict the old
 * `episodeNumber > 5` client rule to prove `episodeNumber` no longer owns
 * any presentation decision.
 */

function episode(
  overrides: Partial<AdminMediaDto> &
    Pick<
      AdminMediaDto,
      'id' | 'title' | 'episodeNumber' | 'accessTier' | 'accessTierOverride'
    >,
): AdminMediaDto {
  return {
    seriesId: 'series-alpha',
    channelName: 'Test Channel',
    caption: 'Test caption',
    category: 'Romance',
    sourceLanguage: 'id',
    hasEmbeddedIndonesianSubtitle: true,
    lifecycleState: 'published',
    objectStorageKey: null,
    objectStorageVariant: null,
    coverImageKey: null,
    thumbnailImageKey: null,
    durationSeconds: null,
    width: null,
    height: null,
    ...overrides,
  };
}

function listProps(
  episodes: AdminMediaDto[],
  overrides: Partial<EpisodeListProps> = {},
): EpisodeListProps {
  return {
    episodes,
    pendingTransitionId: null,
    onTransition: vi.fn(),
    onEditMetadata: vi.fn(),
    pendingTierId: null,
    onTierChange: vi.fn(),
    ...overrides,
  };
}

function renderList(
  episodes: AdminMediaDto[],
  overrides: Partial<EpisodeListProps> = {},
) {
  return render(<EpisodeList {...listProps(episodes, overrides)} />);
}

function overrideSelect(title: string): HTMLSelectElement {
  return screen.getByLabelText(
    new RegExp(`access override for ${title}`, 'i'),
  ) as HTMLSelectElement;
}

function selectedOptionText(select: HTMLSelectElement): string | null {
  return select.options[select.selectedIndex]?.textContent ?? null;
}

describe('EpisodeList effective access vs. override display', () => {
  it('effective Free + Default override: badge says Free, select shows "Default"', () => {
    renderList([
      episode({
        id: 'ep-1',
        title: 'Pilot',
        episodeNumber: 1,
        accessTier: 'free',
        accessTierOverride: null,
      }),
    ]);

    expect(screen.getByLabelText(/effective access: free/i)).toHaveTextContent(
      'Free',
    );
    const select = overrideSelect('Pilot');
    expect(select.value).toBe('default');
    expect(selectedOptionText(select)).toBe('Default');
  });

  it('Default override on an EARLY episode still shows the backend effective result (Premium) — presentation never re-derives from episodeNumber', () => {
    // The old client rule (episodeNumber <= 5 -> free) would render "Free"
    // here. The backend says premium (e.g. its default policy changed) — the
    // UI must report the backend.
    renderList([
      episode({
        id: 'ep-2',
        title: 'Early Episode',
        episodeNumber: 2,
        accessTier: 'premium',
        accessTierOverride: null,
      }),
    ]);

    expect(
      screen.getByLabelText(/effective access: premium/i),
    ).toHaveTextContent('Premium');
    expect(selectedOptionText(overrideSelect('Early Episode'))).toBe('Default');
  });

  it('Default override on a LATE episode still shows the backend effective result (Free) — presentation never re-derives from episodeNumber', () => {
    // The old client rule (episodeNumber > 5 -> premium) would render
    // "Premium" here. The backend says free — the UI must report the backend.
    renderList([
      episode({
        id: 'ep-8-default',
        title: 'Late Episode',
        episodeNumber: 8,
        accessTier: 'free',
        accessTierOverride: null,
      }),
    ]);

    expect(screen.getByLabelText(/effective access: free/i)).toHaveTextContent(
      'Free',
    );
    expect(selectedOptionText(overrideSelect('Late Episode'))).toBe('Default');
  });

  it('episode 2 forced premium: badge says Premium, select shows "Force Premium"', () => {
    renderList([
      episode({
        id: 'ep-2-forced',
        title: 'Early Premium',
        episodeNumber: 2,
        accessTier: 'premium',
        accessTierOverride: 'premium',
      }),
    ]);

    expect(
      screen.getByLabelText(/effective access: premium/i),
    ).toHaveTextContent('Premium');
    const select = overrideSelect('Early Premium');
    expect(select.value).toBe('premium');
    expect(selectedOptionText(select)).toBe('Force Premium');
  });

  it('episode 8 forced free: badge says Free, select shows "Force Free"', () => {
    renderList([
      episode({
        id: 'ep-8-forced',
        title: 'Late Free',
        episodeNumber: 8,
        accessTier: 'free',
        accessTierOverride: 'free',
      }),
    ]);

    expect(screen.getByLabelText(/effective access: free/i)).toHaveTextContent(
      'Free',
    );
    const select = overrideSelect('Late Free');
    expect(select.value).toBe('free');
    expect(selectedOptionText(select)).toBe('Force Free');
  });

  it('the select exposes exactly the three backend states — Default, Force Free, Force Premium — and emits null/free/premium', () => {
    const onTierChange = vi.fn();
    const row = episode({
      id: 'ep-options',
      title: 'Options Row',
      episodeNumber: 3,
      accessTier: 'premium',
      accessTierOverride: 'premium',
    });
    renderList([row], { onTierChange });

    const select = overrideSelect('Options Row');
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      'Default',
      'Force Free',
      'Force Premium',
    ]);

    fireEvent.change(select, { target: { value: 'default' } });
    expect(onTierChange).toHaveBeenLastCalledWith(row, null);
    fireEvent.change(select, { target: { value: 'free' } });
    expect(onTierChange).toHaveBeenLastCalledWith(row, 'free');
    fireEvent.change(select, { target: { value: 'premium' } });
    expect(onTierChange).toHaveBeenLastCalledWith(row, 'premium');
  });

  it('labels the two concepts visibly ("Access"/"Override") and distinctly for screen readers', () => {
    renderList([
      episode({
        id: 'ep-a11y',
        title: 'A11y Row',
        episodeNumber: 4,
        accessTier: 'free',
        accessTierOverride: null,
      }),
    ]);

    // Visible micro-labels — meaning is not carried by badge color alone.
    // "Access" appears both as the table column header and as the in-cell
    // micro-label span; assert both distinctly.
    // The header names both concepts so the column reads as actionable, not
    // merely informational.
    expect(
      screen.getByRole('columnheader', { name: 'Access / Override' }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText('Access').some((el) => el.tagName === 'SPAN'),
    ).toBe(true);
    expect(screen.getByText('Override').tagName).toBe('SPAN');

    // Distinct accessible names: the effective result and the policy control
    // can never be confused by a screen reader.
    expect(screen.getByLabelText(/effective access: free/i)).not.toBe(
      screen.getByLabelText(/access override for a11y row/i),
    );
  });

  it('the phone card renders the override select at the 44px touch-target floor, while the table cell stays compact', () => {
    const row = episode({
      id: 'ep-touch',
      title: 'Touch Row',
      episodeNumber: 6,
      accessTier: 'premium',
      accessTierOverride: null,
    });

    // Matches the `Button` primitive's documented rule: `sm` shrinks padding
    // and font, never the 44px tappable height. The select is the control
    // sitting next to the effective-access badge, so it must not be the one
    // exception to that floor.
    const desktop = renderAtWidth(
      <EpisodeList {...listProps([row])} />,
      DESKTOP_WIDTH,
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(overrideSelect('Touch Row').className).toContain('min-h-11');
    expect(overrideSelect('Touch Row').className).toContain('text-xs');
    desktop.unmount();

    renderAtWidth(<EpisodeList {...listProps([row])} />, PHONE_WIDTH);
    expect(screen.getByRole('article')).toBeInTheDocument();
    expect(overrideSelect('Touch Row').className).toContain('min-h-11');
    expect(overrideSelect('Touch Row').className).toContain('text-sm');
  });

  it('disables the override select while its row mutation is in flight (loading state)', () => {
    renderList(
      [
        episode({
          id: 'ep-pending',
          title: 'Pending Row',
          episodeNumber: 5,
          accessTier: 'free',
          accessTierOverride: null,
        }),
      ],
      { pendingTierId: 'ep-pending' },
    );

    expect(overrideSelect('Pending Row')).toBeDisabled();
  });
});
