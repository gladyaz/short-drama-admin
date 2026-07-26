import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderAtWidth } from '../../test/renderAtWidth';
import { SeriesFiltersBar } from './SeriesFiltersBar';

const PHONE_WIDTH = 375;
const DESKTOP_WIDTH = 1024;

function baseProps() {
  return {
    query: '',
    onQueryChange: vi.fn(),
    includeArchived: false,
    onIncludeArchivedChange: vi.fn(),
  };
}

describe('SeriesFiltersBar collapsible toolbar (11C-R3)', () => {
  it('renders search + "Show archived" expanded, with no toggle, at the DEFAULT viewport (no width ever picked)', () => {
    render(<SeriesFiltersBar {...baseProps()} />);

    expect(screen.getByLabelText(/search series/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/show archived/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /show filters/i }),
    ).not.toBeInTheDocument();
  });

  it('renders the controls expanded at sm/md+ (desktop) width', () => {
    renderAtWidth(<SeriesFiltersBar {...baseProps()} />, DESKTOP_WIDTH);

    expect(screen.getByLabelText(/search series/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /show filters/i }),
    ).not.toBeInTheDocument();
  });

  it('collapses behind a "Show filters" toggle below md (phone width)', () => {
    renderAtWidth(<SeriesFiltersBar {...baseProps()} />, PHONE_WIDTH);

    expect(
      screen.getByRole('button', { name: /show filters/i }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/search series/i)).not.toBeInTheDocument();
  });

  it('expands on tap, and the controls stay fully usable', () => {
    const onQueryChange = vi.fn();
    renderAtWidth(
      <SeriesFiltersBar {...baseProps()} onQueryChange={onQueryChange} />,
      PHONE_WIDTH,
    );

    fireEvent.click(screen.getByRole('button', { name: /show filters/i }));

    fireEvent.change(screen.getByLabelText(/search series/i), {
      target: { value: 'beta' },
    });
    expect(onQueryChange).toHaveBeenCalledWith('beta');
    expect(screen.getByLabelText(/show archived/i)).toBeInTheDocument();
  });
});
