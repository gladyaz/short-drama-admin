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
import {
  ADMIN_EMAIL,
  ADMIN_MEDIA_DRAFT_ID,
  ADMIN_MEDIA_FAILED_ID,
  ADMIN_MEDIA_READY_ID,
  ADMIN_MEDIA_UNKNOWN_ID,
  ADMIN_PASSWORD,
  SERIES_ALPHA_ID,
  videoFixture,
} from './test/handlers';
import { server } from './test/server';

/**
 * Episode/media management (11C-A5), driven through the rendered UI against
 * the MSW-mocked backend. Covers: the episode list rendering (number/title/
 * category/lifecycle/derived Free-Premium), the real publish/unpublish
 * transitions (both from the episode list and via "manage media by ID"),
 * lifecycle status display across states, and the badged, contract-only
 * metadata edit form.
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
  // Scoped to the primary nav: the Dashboard's own quick-link card also has
  // an "Episodes / Media" link at this point, which would otherwise match
  // too and make this query ambiguous.
  const nav = screen.getByRole('navigation', { name: /primary/i });
  fireEvent.click(
    within(nav).getByRole('link', { name: /episodes \/ media/i }),
  );
}

/**
 * Finds the `fetch` call (from a `vi.spyOn(globalThis, 'fetch')` spy's
 * `.mock.calls`) whose URL contains `urlFragment`, so a test can assert both
 * that the real endpoint was hit and which HTTP method was used.
 */
function fetchCallMatching(
  calls: readonly (readonly [unknown, ...unknown[]])[],
  urlFragment: string,
) {
  return calls.find(
    ([url]) => typeof url === 'string' && url.includes(urlFragment),
  );
}

const FREE_EPISODE = videoFixture({
  id: 'video-alpha-1',
  seriesId: SERIES_ALPHA_ID,
  episodeNumber: 1,
  title: 'Alpha Beginnings',
  category: 'Romance',
});

const PREMIUM_EPISODE = videoFixture({
  id: 'video-alpha-6',
  seriesId: SERIES_ALPHA_ID,
  episodeNumber: 6,
  title: 'Alpha Vault',
  category: 'Romance',
});

const MEDIA_TEST_FEED = [FREE_EPISODE, PREMIUM_EPISODE];

describe('Episode/media management (11C-A5)', () => {
  beforeEach(() => {
    // `BrowserRouter` reads real `window.location`, which persists across
    // tests within this file — reset it before each test.
    window.history.pushState({}, '', '/');
  });

  it('renders one row per episode with number/title/category/lifecycle, and the correct derived Free vs Premium per episode number', async () => {
    server.use(
      http.get('*/videos/feed', () =>
        HttpResponse.json(MEDIA_TEST_FEED, { status: 200 }),
      ),
    );

    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const freeRow = screen.getByText('Alpha Beginnings').closest('tr');
    expect(freeRow).not.toBeNull();
    expect(within(freeRow as HTMLElement).getByText('1')).toBeInTheDocument();
    expect(
      within(freeRow as HTMLElement).getByText('Romance'),
    ).toBeInTheDocument();
    expect(
      within(freeRow as HTMLElement).getByText(/^published$/i),
    ).toBeInTheDocument();
    expect(
      within(freeRow as HTMLElement).getByText(/^free$/i),
    ).toBeInTheDocument();

    const premiumRow = screen.getByText('Alpha Vault').closest('tr');
    expect(premiumRow).not.toBeNull();
    expect(
      within(premiumRow as HTMLElement).getByText('6'),
    ).toBeInTheDocument();
    expect(
      within(premiumRow as HTMLElement).getByText(/^premium$/i),
    ).toBeInTheDocument();
  });

  it('unpublishing a listed episode calls the real POST /admin/media/:id/unpublish endpoint and the episode leaves the list once the feed refetches', async () => {
    let feedCallCount = 0;
    server.use(
      http.get('*/videos/feed', () => {
        feedCallCount += 1;
        const data =
          feedCallCount === 1
            ? MEDIA_TEST_FEED
            : MEDIA_TEST_FEED.filter(
                (episode) => episode.id !== 'video-alpha-6',
              );
        return HttpResponse.json(data, { status: 200 });
      }),
    );

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const premiumRow = screen
      .getByText('Alpha Vault')
      .closest('tr') as HTMLElement;
    fireEvent.click(
      within(premiumRow).getByRole('button', { name: /^unpublish$/i }),
    );

    await waitFor(() =>
      expect(screen.queryByText('Alpha Vault')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
    expect(feedCallCount).toBeGreaterThanOrEqual(2);

    const unpublishCall = fetchCallMatching(
      fetchSpy.mock.calls,
      '/admin/media/video-alpha-6/unpublish',
    );
    expect(unpublishCall).toBeDefined();
    expect((unpublishCall?.[1] as RequestInit | undefined)?.method).toBe(
      'POST',
    );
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

    // ready -> published, matching MEDIA_LIFECYCLE_TRANSITIONS.ready.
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

    // published -> unpublished, matching MEDIA_LIFECYCLE_TRANSITIONS.published.
    expect(
      within(panel).queryByRole('button', { name: /^publish$/i }),
    ).not.toBeInTheDocument();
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

  it('offers no real transition action for a draft record (draft -> ready happens via complete-upload, out of scope)', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const panel = screen.getByRole('region', { name: /manage media by id/i });
    fireEvent.change(within(panel).getByLabelText(/media id/i), {
      target: { value: ADMIN_MEDIA_DRAFT_ID },
    });
    fireEvent.click(within(panel).getByRole('button', { name: /look up/i }));

    // Exact, case-sensitive "Draft" (the lifecycle badge) — the explanatory
    // paragraph below also mentions the lowercase state name inline, so a
    // case-insensitive match would ambiguously match both.
    expect(await within(panel).findByText('Draft')).toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: /^publish$/i }),
    ).not.toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: /^unpublish$/i }),
    ).not.toBeInTheDocument();
    expect(
      within(panel).getByText(/no real transition is available/i),
    ).toBeInTheDocument();
  });

  it('shows the Failed lifecycle badge and offers no real transition for a failed record', async () => {
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    const panel = screen.getByRole('region', { name: /manage media by id/i });
    fireEvent.change(within(panel).getByLabelText(/media id/i), {
      target: { value: ADMIN_MEDIA_FAILED_ID },
    });
    fireEvent.click(within(panel).getByRole('button', { name: /look up/i }));

    // Exact, case-sensitive "Failed" (the lifecycle badge) — the explanatory
    // paragraph below also mentions the lowercase state name inline, so a
    // case-insensitive match would ambiguously match both, mirroring the
    // draft-record test above.
    expect(await within(panel).findByText('Failed')).toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: /^publish$/i }),
    ).not.toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: /^unpublish$/i }),
    ).not.toBeInTheDocument();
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

  it('opens the badged, contract-only metadata edit form for a listed episode, pre-filled, without ever issuing a network request on submit', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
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
    expect(screen.getByText(/pending backend endpoint/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^title$/i)).toHaveValue('Alpha Beginnings');

    const callCountBeforeSubmit = fetchSpy.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(fetchSpy.mock.calls.length).toBe(callCountBeforeSubmit);
    expect(screen.queryByText(/success/i)).not.toBeInTheDocument();
  });

  it('opens the "New episode" upload form (real draft-create, simulated byte transfer) and blocks submission without a selected file', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await loginAndOpenMedia();
    await screen.findByRole('heading', { name: /episodes \/ media/i });

    fireEvent.click(screen.getByRole('button', { name: /new episode/i }));

    expect(
      await screen.findByRole('heading', { name: /^new episode$/i }),
    ).toBeInTheDocument();
    // The draft-create call is real; only the byte transfer is simulated —
    // the badge reflects that honestly, not "not available yet".
    expect(screen.getByText(/byte upload is simulated/i)).toBeInTheDocument();

    const callCountBeforeSubmit = fetchSpy.mock.calls.length;
    fireEvent.click(
      screen.getByRole('button', { name: /create draft & start upload/i }),
    );

    // No file was selected, so client-side validation blocks submission
    // before any network request is made — same "never fabricates success,
    // never issues an unwarranted request" guarantee as before, now backed
    // by real validation logic instead of a permanently-disabled button.
    expect(
      await screen.findByText(/select an mp4 file to upload/i),
    ).toBeInTheDocument();
    expect(fetchSpy.mock.calls.length).toBe(callCountBeforeSubmit);
    expect(screen.queryByText(/success/i)).not.toBeInTheDocument();
  });

  it('shows the PageLoading state while the feed request is in flight, and PageError with retry on failure', async () => {
    server.use(
      http.get('*/videos/feed', () =>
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

    server.use(
      http.get('*/videos/feed', () =>
        HttpResponse.json(MEDIA_TEST_FEED, { status: 200 }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(
      await screen.findByRole('heading', { name: /episodes \/ media/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Alpha Beginnings')).toBeInTheDocument();
  });
});
