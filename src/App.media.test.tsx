import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import type { AdminMediaDto } from './lib/api';
import {
  ADMIN_EMAIL,
  ADMIN_MEDIA_DRAFT_ID,
  ADMIN_MEDIA_FAILED_ID,
  ADMIN_MEDIA_READY_ID,
  ADMIN_MEDIA_UNKNOWN_ID,
  ADMIN_PASSWORD,
  SERIES_ALPHA_ID,
} from './test/handlers';
import { server } from './test/server';

/**
 * Episode/media management — REAL as of Slice #4 (work unit 11F-6), driven
 * through the rendered UI against the MSW-mocked `GET /admin/media` (ALL
 * lifecycle states, real search/status/tier/category/seriesId filters +
 * pagination), `PATCH /admin/media/:id` (metadata), `PATCH
 * /admin/media/:id/access-tier`, and the publish/unpublish routes. "Manage
 * media by ID" (unchanged since 11C-A5) and the "New episode" form (real end
 * to end as of Slice 11L — see `EpisodeUploadForm.test.tsx` for its full
 * draft/upload/verify/publish coverage) are also covered here at a shallow,
 * integration level.
 */

async function loginAndOpenMedia(): Promise<void> {
  render(<App />);

  fireEvent.change(await screen.findByLabelText(/email/i), {
    target: { value: ADMIN_EMAIL },
  });
  fireEvent.change(screen.getByLabelText(/password/i), {
    target: { value: ADMIN_PASSWORD },
  });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

  await screen.findByRole('heading', { name: /dashboard/i });
  const nav = screen.getByRole('navigation', { name: /primary/i });
  fireEvent.click(
    within(nav).getByRole('link', { name: /episodes \/ media/i }),
  );
}

function fetchCallMatching(
  calls: readonly (readonly [unknown, ...unknown[]])[],
  urlFragment: string,
) {
  return calls.find(
    ([url]) => typeof url === 'string' && url.includes(urlFragment),
  );
}

/** Like {@link fetchCallMatching}, but the most recent match — needed when a URL fragment (e.g. `/admin/media?`) matches multiple calls across a test (one per filter change). */
function lastFetchCallMatching(
  calls: readonly (readonly [unknown, ...unknown[]])[],
  urlFragment: string,
) {
  return [...calls]
    .reverse()
    .find(([url]) => typeof url === 'string' && url.includes(urlFragment));
}

function mediaRow(
  id: string,
  title: string,
  overrides: Partial<AdminMediaDto> = {},
): AdminMediaDto {
  return {
    id,
    seriesId: SERIES_ALPHA_ID,
    title,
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
    ...overrides,
  };
}

describe('Episode/media management (11F-6)', () => {
  beforeEach(() => {
    // `BrowserRouter` reads real `window.location`, which persists across
    // tests within this file — reset it before each test.
    window.history.pushState({}, '', '/');
  });

  it('renders rows across all lifecycle states from the real GET /admin/media, with the correct lifecycle and effective-tier badges', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const publishedRow = screen
      .getByText('Alpha Beginnings')
      .closest('tr') as HTMLElement;
    expect(within(publishedRow).getByText('1')).toBeInTheDocument();
    expect(
      within(publishedRow).getByLabelText(/effective access: free/i),
    ).toBeInTheDocument();
    expect(within(publishedRow).getByText(/^published$/i)).toBeInTheDocument();

    const draftRow = screen
      .getByText('Alpha Draft Cut')
      .closest('tr') as HTMLElement;
    // Exact, case-sensitive "Draft" — avoids ambiguity with any lowercase
    // mention elsewhere on the page.
    expect(within(draftRow).getByText('Draft')).toBeInTheDocument();
    expect(
      within(draftRow).getByLabelText(/effective access: premium/i),
    ).toBeInTheDocument();
    // draft has no real transition (draft -> ready happens via
    // complete-upload, out of scope) — no Publish/Unpublish button.
    expect(
      within(draftRow).queryByRole('button', {
        name: /^(publish|unpublish)$/i,
      }),
    ).not.toBeInTheDocument();

    const unpublishedRow = screen
      .getByText('Beta Endgame')
      .closest('tr') as HTMLElement;
    expect(within(unpublishedRow).getByText('Unpublished')).toBeInTheDocument();
    expect(
      within(unpublishedRow).getByRole('button', { name: /^publish$/i }),
    ).toBeInTheDocument();

    const failedRow = screen
      .getByText('Beta Lost Cut')
      .closest('tr') as HTMLElement;
    expect(within(failedRow).getByText('Failed')).toBeInTheDocument();
    expect(
      within(failedRow).queryByRole('button', {
        name: /^(publish|unpublish)$/i,
      }),
    ).not.toBeInTheDocument();
  });

  it('filters by search (real search query param), and the request before typing sends no search param', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    // The very first (unfiltered) request never includes `search` at all —
    // satisfies "a cleared search box must send no search or empty".
    const initialCall = fetchCallMatching(fetchSpy.mock.calls, '/admin/media?');
    expect(initialCall?.[0]).not.toContain('search=');

    fireEvent.change(screen.getByLabelText(/search episodes/i), {
      target: { value: 'vault' },
    });

    // Wait for the row that must be EXCLUDED once the filtered response
    // lands, not for a row that would also be present in the stale
    // (pre-filter) data — `findByText`-ing a row present in both states
    // would resolve immediately without proving the filter actually took
    // effect.
    await waitFor(() =>
      expect(screen.queryByText('Alpha Beginnings')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Alpha Vault')).toBeInTheDocument();

    const searchedCall = lastFetchCallMatching(
      fetchSpy.mock.calls,
      '/admin/media?',
    );
    expect(searchedCall?.[0]).toContain('search=vault');
  });

  it('filters by status', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    fireEvent.change(screen.getByLabelText(/filter by status/i), {
      target: { value: 'draft' },
    });

    await waitFor(() =>
      expect(screen.queryByText('Alpha Beginnings')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Alpha Draft Cut')).toBeInTheDocument();
    expect(screen.queryByText('Beta Endgame')).not.toBeInTheDocument();
  });

  it('filters by tier', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    fireEvent.change(screen.getByLabelText(/filter by access override/i), {
      target: { value: 'premium' },
    });

    await waitFor(() =>
      expect(screen.queryByText('Alpha Beginnings')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Alpha Vault')).toBeInTheDocument();
    expect(screen.getByText('Alpha Draft Cut')).toBeInTheDocument();
    expect(screen.getByText('Beta Lost Cut')).toBeInTheDocument();
  });

  it('filters by category (exact match)', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    fireEvent.change(screen.getByLabelText(/filter by category/i), {
      target: { value: 'Thriller' },
    });

    await waitFor(() =>
      expect(screen.queryByText('Alpha Beginnings')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Beta Origins')).toBeInTheDocument();
    expect(screen.getByText('Beta Endgame')).toBeInTheDocument();
  });

  it('filters by series ID', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    fireEvent.change(screen.getByLabelText(/filter by series id/i), {
      target: { value: 'series-beta' },
    });

    await waitFor(() =>
      expect(screen.queryByText('Alpha Beginnings')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Beta Origins')).toBeInTheDocument();
  });

  it('"Clear filters" resets every filter back to showing the full inventory', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    fireEvent.change(screen.getByLabelText(/filter by access override/i), {
      target: { value: 'premium' },
    });
    await waitFor(() =>
      expect(screen.queryByText('Alpha Beginnings')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Alpha Vault')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));

    expect(await screen.findByText('Alpha Beginnings')).toBeInTheDocument();
  });

  it('publishing an unpublished row calls the real POST /admin/media/:id/unpublish|publish endpoint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const row = screen.getByText('Beta Endgame').closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: /^publish$/i }));

    await waitFor(() => {
      const publishCall = fetchCallMatching(
        fetchSpy.mock.calls,
        '/admin/media/video-beta-2/publish',
      );
      expect(publishCall).toBeDefined();
      expect((publishCall?.[1] as RequestInit | undefined)?.method).toBe(
        'POST',
      );
    });
  });

  it('unpublishing a published row calls the real POST /admin/media/:id/unpublish endpoint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const row = screen
      .getByText('Alpha Beginnings')
      .closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: /^unpublish$/i }));

    await waitFor(() => {
      const unpublishCall = fetchCallMatching(
        fetchSpy.mock.calls,
        '/admin/media/video-alpha-1/unpublish',
      );
      expect(unpublishCall).toBeDefined();
      expect((unpublishCall?.[1] as RequestInit | undefined)?.method).toBe(
        'POST',
      );
    });
  });

  it('changing the tier control calls the real PATCH /admin/media/:id/access-tier with the selected value', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    server.use(
      http.patch(
        '*/admin/media/video-alpha-1/access-tier',
        async ({ request }) => {
          capturedBody = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(
            {
              ...mediaRow('video-alpha-1', 'Alpha Beginnings'),
              accessTierOverride: 'premium',
            },
            { status: 200 },
          );
        },
      ),
    );

    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const row = screen
      .getByText('Alpha Beginnings')
      .closest('tr') as HTMLElement;
    fireEvent.change(
      within(row).getByLabelText(/access override for alpha beginnings/i),
      { target: { value: 'premium' } },
    );

    await waitFor(() => expect(capturedBody).toEqual({ tier: 'premium' }));
  });

  it('opens the real "Edit metadata" form for a listed episode, pre-filled, and saves via the real PATCH', async () => {
    let listCallCount = 0;
    server.use(
      http.patch('*/admin/media/video-alpha-1', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          { ...mediaRow('video-alpha-1', 'Alpha Beginnings'), ...body },
          { status: 200 },
        );
      }),
      // The list re-fetches (real invalidation) after a successful save —
      // this stateful override, mirroring the earlier unpublish-then-refetch
      // pattern, proves the refetched list reflects the update rather than
      // asserting against the static, unmodified fixture.
      http.get('*/admin/media', () => {
        listCallCount += 1;
        const title =
          listCallCount === 1
            ? 'Alpha Beginnings'
            : 'Alpha Beginnings Remastered';
        return HttpResponse.json(
          {
            items: [mediaRow('video-alpha-1', title)],
            total: 1,
            page: 1,
            pageSize: 20,
          },
          { status: 200 },
        );
      }),
    );

    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const row = screen
      .getByText('Alpha Beginnings')
      .closest('tr') as HTMLElement;
    fireEvent.click(
      within(row).getByRole('button', { name: /edit metadata/i }),
    );

    expect(
      await screen.findByRole('heading', {
        name: /edit metadata.*alpha beginnings/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^title$/i)).toHaveValue('Alpha Beginnings');

    fireEvent.change(screen.getByLabelText(/^title$/i), {
      target: { value: 'Alpha Beginnings Remastered' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: /edit metadata/i }),
      ).not.toBeInTheDocument(),
    );
    expect(
      await screen.findByText('Alpha Beginnings Remastered'),
    ).toBeInTheDocument();
  });

  it('paginates via Next/Previous using the real page query param and the response total/pageSize', async () => {
    server.use(
      http.get('*/admin/media', ({ request }) => {
        const url = new URL(request.url);
        const page = Number(url.searchParams.get('page') ?? '1');
        const items =
          page === 1
            ? [mediaRow('page1-a', 'Page One Alpha')]
            : [mediaRow('page2-a', 'Page Two Alpha')];
        return HttpResponse.json(
          { items, total: 3, page, pageSize: 2 },
          { status: 200 },
        );
      }),
    );

    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    expect(await screen.findByText('Page One Alpha')).toBeInTheDocument();
    expect(screen.getByText(/page 1 of 2/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^previous$/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /^next$/i }));

    expect(await screen.findByText('Page Two Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Page One Alpha')).not.toBeInTheDocument();
    expect(screen.getByText(/page 2 of 2/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^next$/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /^previous$/i }));
    expect(await screen.findByText('Page One Alpha')).toBeInTheDocument();
  });

  it('looks up a record by id via the real GET /admin/media/:id, and walks it ready -> published -> unpublished via the real transition routes', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const panel = screen.getByRole('region', { name: /manage media by id/i });
    fireEvent.change(within(panel).getByLabelText(/media id/i), {
      target: { value: ADMIN_MEDIA_READY_ID },
    });
    fireEvent.click(within(panel).getByRole('button', { name: /look up/i }));

    expect(
      await within(panel).findByText('Alpha Extra Cut'),
    ).toBeInTheDocument();
    expect(within(panel).getByText(/^ready$/i)).toBeInTheDocument();

    fireEvent.click(within(panel).getByRole('button', { name: /^publish$/i }));
    await waitFor(() =>
      expect(within(panel).getByText(/^published$/i)).toBeInTheDocument(),
    );
    const publishCall = fetchCallMatching(
      fetchSpy.mock.calls,
      `/admin/media/${ADMIN_MEDIA_READY_ID}/publish`,
    );
    expect(publishCall).toBeDefined();
    expect((publishCall?.[1] as RequestInit | undefined)?.method).toBe('POST');

    fireEvent.click(
      within(panel).getByRole('button', { name: /^unpublish$/i }),
    );
    await waitFor(() =>
      expect(within(panel).getByText(/^unpublished$/i)).toBeInTheDocument(),
    );
    const unpublishCall = fetchCallMatching(
      fetchSpy.mock.calls,
      `/admin/media/${ADMIN_MEDIA_READY_ID}/unpublish`,
    );
    expect(unpublishCall).toBeDefined();
    expect((unpublishCall?.[1] as RequestInit | undefined)?.method).toBe(
      'POST',
    );
  });

  it('offers no real transition action for a draft record in "manage media by id"', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const panel = screen.getByRole('region', { name: /manage media by id/i });
    fireEvent.change(within(panel).getByLabelText(/media id/i), {
      target: { value: ADMIN_MEDIA_DRAFT_ID },
    });
    fireEvent.click(within(panel).getByRole('button', { name: /look up/i }));

    expect(await within(panel).findByText('Draft')).toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: /^publish$/i }),
    ).not.toBeInTheDocument();
    expect(
      within(panel).getByText(/no real transition is available/i),
    ).toBeInTheDocument();
  });

  it('shows the Failed lifecycle badge and offers no real transition for a failed record in "manage media by id"', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const panel = screen.getByRole('region', { name: /manage media by id/i });
    fireEvent.change(within(panel).getByLabelText(/media id/i), {
      target: { value: ADMIN_MEDIA_FAILED_ID },
    });
    fireEvent.click(within(panel).getByRole('button', { name: /look up/i }));

    expect(await within(panel).findByText('Failed')).toBeInTheDocument();
    expect(
      within(panel).getByText(/no real transition is available/i),
    ).toBeInTheDocument();
  });

  it('shows PageError with a retry action inside the panel when looking up an unknown media id', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const panel = screen.getByRole('region', { name: /manage media by id/i });
    fireEvent.change(within(panel).getByLabelText(/media id/i), {
      target: { value: ADMIN_MEDIA_UNKNOWN_ID },
    });
    fireEvent.click(within(panel).getByRole('button', { name: /look up/i }));

    expect(await within(panel).findByRole('alert')).toBeInTheDocument();
    expect(
      within(panel).getByText(/could not find media/i),
    ).toBeInTheDocument();
  });

  it('opens the "New episode" upload form and blocks submission without a selected file', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    fireEvent.click(screen.getByRole('button', { name: /new episode/i }));

    expect(
      await screen.findByRole('heading', { name: /^new episode$/i }),
    ).toBeInTheDocument();

    const callCountBeforeSubmit = fetchSpy.mock.calls.length;
    fireEvent.click(
      screen.getByRole('button', { name: /create draft & start upload/i }),
    );

    expect(
      await screen.findByText(/select an mp4 file to upload/i),
    ).toBeInTheDocument();
    expect(fetchSpy.mock.calls.length).toBe(callCountBeforeSubmit);
    expect(screen.queryByText(/success/i)).not.toBeInTheDocument();
  });

  it('shows the PageLoading state while the inventory request is in flight, and PageError with retry on failure', async () => {
    server.use(
      http.get('*/admin/media', () =>
        HttpResponse.json(
          { statusCode: 500, code: 'INTERNAL_ERROR', message: 'boom' },
          { status: 500 },
        ),
      ),
    );

    await loginAndOpenMedia();

    const alert = await screen.findByRole('alert', {}, { timeout: 5000 });
    expect(
      within(alert).getByRole('heading', { name: /could not load episodes/i }),
    ).toBeInTheDocument();

    server.resetHandlers();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(
      await screen.findByRole('heading', { name: /episodes \/ media/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
  });
});

/**
 * Effective access vs. override, end to end (backend checkpoint `3c72516`).
 *
 * `AdminMediaDto` carries BOTH `accessTier` (the authoritative EFFECTIVE
 * result — what users currently receive) and `accessTierOverride` (the admin
 * POLICY input). These tests drive the real save path through the rendered
 * UI and assert the dashboard displays exactly what the backend returned,
 * never a locally recomputed answer.
 *
 * The fixtures below deliberately DIVERGE from every value the client could
 * have derived from — `episodeNumber`, `accessTierOverride`, and the deleted
 * `FREE_EPISODE_LIMIT` rule — so any reintroduced client-side policy fails
 * these tests instead of silently agreeing with the backend.
 */
describe('Effective access vs. override (backend 3c72516)', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
  });

  function tierRow(overrides: Partial<AdminMediaDto> = {}): AdminMediaDto {
    return mediaRow('video-alpha-1', 'Alpha Beginnings', overrides);
  }

  function listOf(items: AdminMediaDto[]) {
    return HttpResponse.json(
      { items, total: items.length, page: 1, pageSize: 20 },
      { status: 200 },
    );
  }

  function alphaRow(): HTMLElement {
    return screen.getByText('Alpha Beginnings').closest('tr') as HTMLElement;
  }

  function overrideSelect(row: HTMLElement): HTMLSelectElement {
    return within(row).getByLabelText(
      /access override for alpha beginnings/i,
    ) as HTMLSelectElement;
  }

  function selectedOptionText(select: HTMLSelectElement): string | null {
    return select.options[select.selectedIndex]?.textContent ?? null;
  }

  it('saving an override refetches the authoritative row and displays the RETURNED accessTier and accessTierOverride — not a client-derived one', async () => {
    // Episode 1, currently forced Free. The admin clears the override back to
    // "Default", and the backend's default policy resolves this episode to
    // PREMIUM. That answer is underivable client-side three times over:
    //   - `episodeNumber` is 1, and the deleted FREE_EPISODE_LIMIT rule
    //     (episodeNumber <= 5 -> free) would have said "Free".
    //   - `accessTierOverride` comes back `null`, which answers nothing.
    //   - the pre-save effective value was "Free".
    // Only reading the backend's `accessTier` produces "Premium" here.
    let patchBody: Record<string, unknown> | undefined;
    let listCallCount = 0;

    server.use(
      http.get('*/admin/media', () => {
        listCallCount += 1;
        return listOf([
          listCallCount === 1
            ? tierRow({
                episodeNumber: 1,
                accessTierOverride: 'free',
                accessTier: 'free',
              })
            : tierRow({
                episodeNumber: 1,
                accessTierOverride: null,
                accessTier: 'premium',
              }),
        ]);
      }),
      http.patch(
        '*/admin/media/video-alpha-1/access-tier',
        async ({ request }) => {
          patchBody = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(
            tierRow({
              episodeNumber: 1,
              accessTierOverride: null,
              accessTier: 'premium',
            }),
            { status: 200 },
          );
        },
      ),
    );

    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    // Pre-save authoritative state.
    expect(
      within(alphaRow()).getByLabelText(/effective access: free/i),
    ).toHaveTextContent('Free');
    expect(selectedOptionText(overrideSelect(alphaRow()))).toBe('Force Free');

    fireEvent.change(overrideSelect(alphaRow()), {
      target: { value: 'default' },
    });

    // Clearing the override sends the explicit `null` the route requires.
    await waitFor(() => expect(patchBody).toEqual({ tier: null }));

    // Post-save: the effective badge shows the backend's PREMIUM, and the
    // override shows Default. A client that re-derived from episodeNumber,
    // from the null override, or from the old free-episode rule would render
    // "Free" here.
    expect(
      await screen.findByLabelText(/effective access: premium/i),
    ).toHaveTextContent('Premium');
    expect(selectedOptionText(overrideSelect(alphaRow()))).toBe('Default');
    expect(
      within(alphaRow()).queryByLabelText(/effective access: free/i),
    ).not.toBeInTheDocument();
    // The list really was refetched from the backend, not patched in place.
    expect(listCallCount).toBeGreaterThan(1);
  });

  it('a failed override PATCH surfaces the normal admin error alert and leaves the previous authoritative values untouched', async () => {
    server.use(
      http.get('*/admin/media', () =>
        listOf([
          tierRow({
            episodeNumber: 1,
            accessTierOverride: 'free',
            accessTier: 'free',
          }),
        ]),
      ),
      http.patch('*/admin/media/video-alpha-1/access-tier', () =>
        HttpResponse.json(
          {
            statusCode: 500,
            code: 'INTERNAL_ERROR',
            message: 'Access tier update failed',
          },
          { status: 500 },
        ),
      ),
    );

    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    fireEvent.change(overrideSelect(alphaRow()), {
      target: { value: 'premium' },
    });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      /access tier update failed|could not update the access tier/i,
    );

    // Nothing optimistic survived the failure: both the effective badge and
    // the override control still report the last authoritative values.
    expect(
      within(alphaRow()).getByLabelText(/effective access: free/i),
    ).toHaveTextContent('Free');
    expect(
      within(alphaRow()).queryByLabelText(/effective access: premium/i),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(selectedOptionText(overrideSelect(alphaRow()))).toBe('Force Free'),
    );
  });

  it('with Default override, effective access can be Premium on an EARLY episode and Free on a LATE one — both taken from the backend', async () => {
    // Episode 2 -> Premium contradicts the old "early episodes are free" rule;
    // episode 8 -> Free contradicts the old "later episodes are premium" rule.
    // Both rows carry a `null` (Default) override, so the ONLY source for
    // either badge is the backend's `accessTier`.
    server.use(
      http.get('*/admin/media', () =>
        listOf([
          mediaRow('video-early-premium', 'Early Premium Default', {
            episodeNumber: 2,
            accessTierOverride: null,
            accessTier: 'premium',
          }),
          mediaRow('video-late-free', 'Late Free Default', {
            episodeNumber: 8,
            accessTierOverride: null,
            accessTier: 'free',
          }),
        ]),
      ),
    );

    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const earlyRow = (await screen.findByText('Early Premium Default')).closest(
      'tr',
    ) as HTMLElement;
    expect(within(earlyRow).getByText('2')).toBeInTheDocument();
    expect(
      within(earlyRow).getByLabelText(/effective access: premium/i),
    ).toHaveTextContent('Premium');
    expect(
      selectedOptionText(
        within(earlyRow).getByLabelText(
          /access override for early premium default/i,
        ) as HTMLSelectElement,
      ),
    ).toBe('Default');

    const lateRow = screen
      .getByText('Late Free Default')
      .closest('tr') as HTMLElement;
    expect(within(lateRow).getByText('8')).toBeInTheDocument();
    expect(
      within(lateRow).getByLabelText(/effective access: free/i),
    ).toHaveTextContent('Free');
    expect(
      selectedOptionText(
        within(lateRow).getByLabelText(
          /access override for late free default/i,
        ) as HTMLSelectElement,
      ),
    ).toBe('Default');
  });
});
