import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderAtWidth } from '../../test/renderAtWidth';
import type { AdminMediaDto } from '../../lib/api';
import { EpisodeList, type EpisodeListProps } from './EpisodeList';

/**
 * Responsive inventory list (11C-R2): below `md`, a stacked card variant
 * replaces the 720px-wide table (which forces a sideways scroll on a phone
 * viewport, pushing the Tier/Actions columns off-screen) so every control
 * stays reachable without horizontal scroll. `PHONE_ONLY_QUERY` gates the
 * card branch, so — per the `matchMedia` shim's "every query is `false`
 * until `setViewport`/`renderAtWidth` is called" default — the DEFAULT
 * render (no viewport ever picked) stays on the table, exactly like every
 * existing `App.media.test.tsx` render.
 */

const DESKTOP_WIDTH = 1024;
const PHONE_WIDTH = 375;

const PUBLISHED_EPISODE: AdminMediaDto = {
  id: 'video-published-1',
  seriesId: 'series-alpha',
  title: 'Alpha Beginnings',
  episodeNumber: 1,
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
  accessTierOverride: 'free',
  accessTier: 'free',
};

function baseProps(
  overrides: Partial<EpisodeListProps> = {},
): EpisodeListProps {
  return {
    episodes: [PUBLISHED_EPISODE],
    pendingTransitionId: null,
    onTransition: vi.fn(),
    onEditMetadata: vi.fn(),
    pendingTierId: null,
    onTierChange: vi.fn(),
    ...overrides,
  };
}

describe('EpisodeList (11C-R2 responsive)', () => {
  it('renders the table (not cards) at md+/desktop width', () => {
    renderAtWidth(<EpisodeList {...baseProps()} />, DESKTOP_WIDTH);

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.getByText('Alpha Beginnings').closest('tr')).not.toBeNull();
  });

  it('renders the table (not cards) at the DEFAULT viewport (no width ever picked) — matches every App.media.test.tsx render', () => {
    render(<EpisodeList {...baseProps()} />);

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('renders a stacked card list (not a table) below md, with title/episode/category/lifecycle/tier/actions all present', () => {
    renderAtWidth(<EpisodeList {...baseProps()} />, PHONE_WIDTH);

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const card = screen.getByRole('article');
    expect(within(card).getByText('Alpha Beginnings')).toBeInTheDocument();
    expect(within(card).getByText(/episode 1/i)).toBeInTheDocument();
    expect(within(card).getByText('Romance')).toBeInTheDocument();
    expect(within(card).getByText(/^published$/i)).toBeInTheDocument();
    expect(
      within(card).getByLabelText(/effective access: free/i),
    ).toBeInTheDocument();
    expect(
      within(card).getByLabelText(/access override for alpha beginnings/i),
    ).toBeInTheDocument();
    expect(
      within(card).getByRole('button', { name: /^unpublish$/i }),
    ).toBeInTheDocument();
    expect(
      within(card).getByRole('button', { name: /edit metadata/i }),
    ).toBeInTheDocument();
  });

  it('exposes every card action at >= 44px (the shared Button primitive touch target)', () => {
    renderAtWidth(<EpisodeList {...baseProps()} />, PHONE_WIDTH);

    const card = screen.getByRole('article');
    expect(
      within(card).getByRole('button', { name: /^unpublish$/i }).className,
    ).toContain('min-h-11');
    expect(
      within(card).getByRole('button', { name: /edit metadata/i }).className,
    ).toContain('min-h-11');
  });

  it('the card publish/unpublish button fires the SAME onTransition handler as the table button (no forked logic)', () => {
    const onTransition = vi.fn();
    renderAtWidth(
      <EpisodeList {...baseProps({ onTransition })} />,
      PHONE_WIDTH,
    );

    fireEvent.click(screen.getByRole('button', { name: /^unpublish$/i }));

    expect(onTransition).toHaveBeenCalledTimes(1);
    expect(onTransition).toHaveBeenCalledWith(PUBLISHED_EPISODE, 'unpublish');
  });

  it('the card "Edit metadata" button fires the SAME onEditMetadata handler as the table button', () => {
    const onEditMetadata = vi.fn();
    renderAtWidth(
      <EpisodeList {...baseProps({ onEditMetadata })} />,
      PHONE_WIDTH,
    );

    fireEvent.click(screen.getByRole('button', { name: /edit metadata/i }));

    expect(onEditMetadata).toHaveBeenCalledTimes(1);
    expect(onEditMetadata).toHaveBeenCalledWith(PUBLISHED_EPISODE);
  });

  it('the card tier select fires the SAME onTierChange handler as the table select', () => {
    const onTierChange = vi.fn();
    renderAtWidth(
      <EpisodeList {...baseProps({ onTierChange })} />,
      PHONE_WIDTH,
    );

    fireEvent.change(
      screen.getByLabelText(/access override for alpha beginnings/i),
      { target: { value: 'premium' } },
    );

    expect(onTierChange).toHaveBeenCalledTimes(1);
    expect(onTierChange).toHaveBeenCalledWith(PUBLISHED_EPISODE, 'premium');
  });

  it('table and card render the same set of button labels for the same episode (proves no drift between the two variants)', () => {
    const desktop = renderAtWidth(
      <EpisodeList {...baseProps()} />,
      DESKTOP_WIDTH,
    );
    const desktopButtonNames = Array.from(
      desktop.container.querySelectorAll('button'),
    ).map((button) => button.textContent);
    desktop.unmount();

    const phone = renderAtWidth(<EpisodeList {...baseProps()} />, PHONE_WIDTH);
    const phoneButtonNames = Array.from(
      phone.container.querySelectorAll('button'),
    ).map((button) => button.textContent);

    expect(phoneButtonNames).toEqual(desktopButtonNames);
  });

  it('draft/failed episodes (no real transition) show no Publish/Unpublish action in the card either', () => {
    renderAtWidth(
      <EpisodeList
        {...baseProps({
          episodes: [{ ...PUBLISHED_EPISODE, lifecycleState: 'draft' }],
        })}
      />,
      PHONE_WIDTH,
    );

    const card = screen.getByRole('article');
    expect(
      within(card).queryByRole('button', {
        name: /^(publish|unpublish)$/i,
      }),
    ).not.toBeInTheDocument();
    expect(
      within(card).getByRole('button', { name: /edit metadata/i }),
    ).toBeInTheDocument();
  });

  it('a pending transition disables the card button and shows "Working…", matching the table behaviour', () => {
    renderAtWidth(
      <EpisodeList
        {...baseProps({ pendingTransitionId: PUBLISHED_EPISODE.id })}
      />,
      PHONE_WIDTH,
    );

    const button = screen.getByRole('button', { name: /working/i });
    expect(button).toBeDisabled();
  });
});
