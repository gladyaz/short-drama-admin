import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  ADMIN_SERIES_FIXTURE,
  SERIES_ARCHIVED_ID,
} from './test/handlers';
import { server } from './test/server';

/**
 * Series management — REAL as of Slice #4 (work unit 11F-6), driven through
 * the rendered UI against the MSW-mocked `GET/POST/PATCH /admin/series` +
 * archive/unarchive/delete. Covers: list rendering, search, the "show
 * archived" toggle, real create (incl. 409 duplicate), real edit, archive/
 * unarchive, delete (incl. the 409 SERIES_HAS_PUBLISHED_EPISODES refusal),
 * and the PageLoading/PageError conventions.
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

describe('Series management (11F-6)', () => {
  beforeEach(() => {
    // `BrowserRouter` reads real `window.location`, which persists across
    // tests within this file — reset it before each test.
    window.history.pushState({}, '', '/');
  });

  it('renders one card per non-archived series from the real GET /admin/series', async () => {
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
    expect(screen.getByText('Beta Origins')).toBeInTheDocument();
    // Archived series excluded by default.
    expect(
      screen.queryByText('Gone But Not Forgotten'),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('includes archived series when "Show archived" is checked', async () => {
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.click(screen.getByLabelText(/show archived/i));

    expect(
      await screen.findByText('Gone But Not Forgotten'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    const archivedCard = screen
      .getByText('Gone But Not Forgotten')
      .closest('article') as HTMLElement;
    expect(within(archivedCard).getByText(/^archived$/i)).toBeInTheDocument();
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

  it('narrows the visible series when searching by id', async () => {
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.change(screen.getByLabelText(/search series/i), {
      target: { value: 'series-alpha' },
    });

    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
    expect(screen.queryByText('Beta Origins')).not.toBeInTheDocument();
  });

  it('creates a series via the real POST /admin/series and shows it after the list refetches', async () => {
    let listCallCount = 0;
    server.use(
      http.get('*/admin/series', ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get('includeArchived') === 'true') {
          return HttpResponse.json(ADMIN_SERIES_FIXTURE, { status: 200 });
        }
        listCallCount += 1;
        const base = ADMIN_SERIES_FIXTURE.filter(
          (series) => series.archivedAt === null,
        );
        const data =
          listCallCount === 1
            ? base
            : [
                ...base,
                {
                  id: 'series-gamma',
                  title: 'Gamma Debut',
                  coverImageKey: null,
                  sortOrder: 3,
                  createdAt: '2026-07-25T00:00:00.000Z',
                  updatedAt: '2026-07-25T00:00:00.000Z',
                  archivedAt: null,
                },
              ];
        return HttpResponse.json(data, { status: 200 });
      }),
      http.post('*/admin/series', () =>
        HttpResponse.json(
          {
            id: 'series-gamma',
            title: 'Gamma Debut',
            coverImageKey: null,
            sortOrder: 3,
            createdAt: '2026-07-25T00:00:00.000Z',
            updatedAt: '2026-07-25T00:00:00.000Z',
            archivedAt: null,
          },
          { status: 201 },
        ),
      ),
    );

    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.click(screen.getByRole('button', { name: /new series/i }));
    fireEvent.change(screen.getByLabelText(/series id/i), {
      target: { value: 'series-gamma' },
    });
    fireEvent.change(screen.getByLabelText(/^title$/i), {
      target: { value: 'Gamma Debut' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create series/i }));

    expect(await screen.findByText('Gamma Debut')).toBeInTheDocument();
  });

  it('surfaces a 409 duplicate-id conflict from the real backend without creating anything', async () => {
    server.use(
      http.post('*/admin/series', () =>
        HttpResponse.json(
          {
            statusCode: 409,
            code: 'SERIES_ALREADY_EXISTS',
            message: 'A series with this id already exists',
          },
          { status: 409 },
        ),
      ),
    );

    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.click(screen.getByRole('button', { name: /new series/i }));
    fireEvent.change(screen.getByLabelText(/series id/i), {
      target: { value: 'series-alpha' },
    });
    fireEvent.change(screen.getByLabelText(/^title$/i), {
      target: { value: 'Duplicate' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create series/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /already exists/i,
    );
    // Still exactly the 2 real series — nothing was created.
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('edits a series via the real PATCH /admin/series/:id', async () => {
    let listCallCount = 0;
    server.use(
      http.patch('*/admin/series/series-alpha', () =>
        HttpResponse.json(
          {
            id: 'series-alpha',
            title: 'Alpha Renamed',
            coverImageKey: null,
            sortOrder: 0,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-07-25T00:00:00.000Z',
            archivedAt: null,
          },
          { status: 200 },
        ),
      ),
      // The list re-fetches (real invalidation) after a successful save —
      // this stateful override proves the refetched list reflects the
      // update rather than asserting against the static, unmodified
      // fixture (mirrors the equivalent pattern in `App.media.test.tsx`).
      http.get('*/admin/series', () => {
        listCallCount += 1;
        const title =
          listCallCount === 1 ? 'Alpha Beginnings' : 'Alpha Renamed';
        return HttpResponse.json(
          [
            {
              id: 'series-alpha',
              title,
              coverImageKey: null,
              sortOrder: 0,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
              archivedAt: null,
            },
          ],
          { status: 200 },
        );
      }),
    );

    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    const alphaCard = screen
      .getByText('Alpha Beginnings')
      .closest('article') as HTMLElement;
    fireEvent.click(within(alphaCard).getByRole('button', { name: /^edit$/i }));

    fireEvent.change(screen.getByLabelText(/^title$/i), {
      target: { value: 'Alpha Renamed' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByText('Alpha Renamed')).toBeInTheDocument();
  });

  it('archives a series via the real POST /admin/series/:id/archive', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    const alphaCard = screen
      .getByText('Alpha Beginnings')
      .closest('article') as HTMLElement;
    fireEvent.click(
      within(alphaCard).getByRole('button', { name: /^archive$/i }),
    );

    await waitFor(() => {
      const archiveCall = fetchSpy.mock.calls.find(
        ([url]) =>
          typeof url === 'string' &&
          url.includes('/admin/series/series-alpha/archive'),
      );
      expect(archiveCall).toBeDefined();
      expect((archiveCall?.[1] as RequestInit | undefined)?.method).toBe(
        'POST',
      );
    });
  });

  it('unarchives a series via the real POST /admin/series/:id/unarchive', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    fireEvent.click(screen.getByLabelText(/show archived/i));
    const archivedCard = await screen.findByText('Gone But Not Forgotten');
    const card = archivedCard.closest('article') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: /unarchive/i }));

    await waitFor(() => {
      const unarchiveCall = fetchSpy.mock.calls.find(
        ([url]) =>
          typeof url === 'string' &&
          url.includes(`/admin/series/${SERIES_ARCHIVED_ID}/unarchive`),
      );
      expect(unarchiveCall).toBeDefined();
      expect((unarchiveCall?.[1] as RequestInit | undefined)?.method).toBe(
        'POST',
      );
    });
  });

  it('deletes a series via the real DELETE /admin/series/:id after a two-step confirmation', async () => {
    let deleteCallCount = 0;
    server.use(
      http.delete('*/admin/series/series-beta', () => {
        deleteCallCount += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    const betaCard = screen
      .getByText('Beta Origins')
      .closest('article') as HTMLElement;
    fireEvent.click(
      within(betaCard).getByRole('button', { name: /^delete$/i }),
    );

    // First click only arms the confirmation; nothing is deleted yet.
    expect(deleteCallCount).toBe(0);
    fireEvent.click(
      within(betaCard).getByRole('button', { name: /confirm delete/i }),
    );

    await waitFor(() => expect(deleteCallCount).toBe(1));
  });

  it('surfaces a 409 SERIES_HAS_PUBLISHED_EPISODES refusal with a clear message and does not remove the card', async () => {
    server.use(
      http.delete('*/admin/series/series-alpha', () =>
        HttpResponse.json(
          {
            statusCode: 409,
            code: 'SERIES_HAS_PUBLISHED_EPISODES',
            message: 'Series has published episodes',
          },
          { status: 409 },
        ),
      ),
    );

    await loginAndOpenSeries();
    await screen.findByRole('heading', { name: /^series$/i });

    const alphaCard = screen
      .getByText('Alpha Beginnings')
      .closest('article') as HTMLElement;
    fireEvent.click(
      within(alphaCard).getByRole('button', { name: /^delete$/i }),
    );
    fireEvent.click(
      within(alphaCard).getByRole('button', { name: /confirm delete/i }),
    );

    expect(
      await within(alphaCard).findByText(
        /published episodes and cannot be deleted/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
  });

  it('shows the PageLoading state (not the login page or stale content) while the series request is in flight', async () => {
    server.use(
      http.get('*/admin/series', async ({ request }) => {
        await delay(50);
        const url = new URL(request.url);
        const includeArchived =
          url.searchParams.get('includeArchived') === 'true';
        const data = includeArchived
          ? ADMIN_SERIES_FIXTURE
          : ADMIN_SERIES_FIXTURE.filter((series) => series.archivedAt === null);
        return HttpResponse.json(data, { status: 200 });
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

  it('shows PageError with a retry action when the series request fails, and retry recovers once it succeeds again', async () => {
    server.use(
      http.get('*/admin/series', () =>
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
      http.get('*/admin/series', ({ request }) => {
        const url = new URL(request.url);
        const includeArchived =
          url.searchParams.get('includeArchived') === 'true';
        const data = includeArchived
          ? ADMIN_SERIES_FIXTURE
          : ADMIN_SERIES_FIXTURE.filter((series) => series.archivedAt === null);
        return HttpResponse.json(data, { status: 200 });
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(
      await screen.findByRole('heading', { name: /^series$/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
  });
});
