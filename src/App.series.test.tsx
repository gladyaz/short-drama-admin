import { fireEvent, render, screen, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  VIDEO_FEED_FIXTURE,
} from './test/handlers';
import { server } from './test/server';

/**
 * Series management (11C-A4), driven through the rendered UI against the
 * MSW-mocked `GET /videos/feed`. Covers: series-list rendering (grouped from
 * the flat feed, with correct episode counts and a published-only status
 * summary), client-side search/category filtering, the badged contract-only
 * create/edit form, and the PageLoading/PageError conventions (including
 * that retry recovers).
 */

async function loginAndOpenSeries(): Promise<void> {
  render(<App />);

  fireEvent.change(await screen.findByLabelText(/email/i), {
    target: { value: ADMIN_EMAIL },
  });
  fireEvent.change(screen.getByLabelText(/password/i), {
    target: { value: ADMIN_PASSWORD },
  });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

  await screen.findByRole('heading', { name: /dashboard/i });
  fireEvent.click(screen.getByRole('link', { name: /^series$/i }));
}

describe('Series management (11C-A4)', () => {
  beforeEach(() => {
    // `BrowserRouter` reads real `window.location`, which persists across
    // tests within this file — reset it before each test.
    window.history.pushState({}, '', '/');
  });

  it('renders one series card per distinct seriesId, with an accurate episode count and published-only status summary', async () => {
    await loginAndOpenSeries();

    await screen.findByRole('heading', { name: /^series$/i });

    const alphaCard = screen.getByText('Alpha Beginnings').closest('article');
    expect(alphaCard).not.toBeNull();
    expect(
      within(alphaCard as HTMLElement).getByText('3 episodes'),
    ).toBeInTheDocument();
    expect(
      within(alphaCard as HTMLElement).getByText('3 published episodes'),
    ).toBeInTheDocument();

    const betaCard = screen.getByText('Beta Origins').closest('article');
    expect(betaCard).not.toBeNull();
    expect(
      within(betaCard as HTMLElement).getByText('2 episodes'),
    ).toBeInTheDocument();
    expect(
      within(betaCard as HTMLElement).getByText('2 published episodes'),
    ).toBeInTheDocument();

    // Exactly 2 cards, matching the 2 distinct seriesIds in the fixture.
    expect(screen.getAllByRole('article')).toHaveLength(2);
    // No fabricated cover image — always the styled placeholder.
    expect(screen.getAllByText('No cover')).toHaveLength(2);
  });

  it('narrows the visible series when searching by title', async () => {
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.change(screen.getByLabelText(/search series/i), {
      target: { value: 'beta' },
    });

    expect(screen.getByText('Beta Origins')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Beginnings')).not.toBeInTheDocument();
  });

  it('narrows the visible series when searching by seriesId', async () => {
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.change(screen.getByLabelText(/search series/i), {
      target: { value: 'series-alpha' },
    });

    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
    expect(screen.queryByText('Beta Origins')).not.toBeInTheDocument();
  });

  it('narrows the visible series by category filter', async () => {
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.change(screen.getByLabelText(/filter by category/i), {
      target: { value: 'Thriller' },
    });

    expect(screen.getByText('Beta Origins')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Beginnings')).not.toBeInTheDocument();
  });

  it('shows a "no series match" message when search and category combine to exclude everything', async () => {
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.change(screen.getByLabelText(/filter by category/i), {
      target: { value: 'Thriller' },
    });
    fireEvent.change(screen.getByLabelText(/search series/i), {
      target: { value: 'alpha' },
    });

    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.getByText(/no series match/i)).toBeInTheDocument();
  });

  it('opens the badged, contract-only create form from "New series" without fabricating a series', async () => {
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.click(screen.getByRole('button', { name: /new series/i }));

    expect(
      await screen.findByRole('heading', { name: /new series/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/pending backend endpoint/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /create series/i }),
    ).toBeDisabled();
    // Still exactly the 2 real series — nothing was created.
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('shows the PageLoading state (not the login page or stale content) while the feed request is in flight', async () => {
    server.use(
      http.get('*/videos/feed', async () => {
        await delay(50);
        return HttpResponse.json(VIDEO_FEED_FIXTURE, { status: 200 });
      }),
    );

    await loginAndOpenSeries();

    expect(
      screen.getByRole('status', { name: /loading series/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /^series$/i }),
    ).not.toBeInTheDocument();

    expect(
      await screen.findByRole('heading', { name: /^series$/i }),
    ).toBeInTheDocument();
  });

  it('shows PageError with a retry action when the feed request fails, and retry recovers once the feed succeeds again', async () => {
    server.use(
      http.get('*/videos/feed', () =>
        HttpResponse.json(
          { statusCode: 500, code: 'INTERNAL_ERROR', message: 'boom' },
          { status: 500 },
        ),
      ),
    );

    await loginAndOpenSeries();

    const alert = await screen.findByRole('alert', {}, { timeout: 5000 });
    expect(
      within(alert).getByRole('heading', { name: /could not load series/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /^series$/i }),
    ).not.toBeInTheDocument();

    server.use(
      http.get('*/videos/feed', () =>
        HttpResponse.json(VIDEO_FEED_FIXTURE, { status: 200 }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(
      await screen.findByRole('heading', { name: /^series$/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
  });
});
