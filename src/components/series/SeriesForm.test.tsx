import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessTokenProvider, type SeriesDto } from '../../lib/api';
import { ADMIN_ACCESS_TOKEN } from '../../test/handlers';
import { server } from '../../test/server';
import { SeriesForm } from './SeriesForm';

/**
 * The Series create/edit form is REAL as of Slice #4 (work unit 11F-6):
 * `POST /admin/series` / `PATCH /admin/series/:id`. These tests render the
 * form in isolation against MSW, mirroring `EpisodeUploadForm.test.tsx`'s
 * pattern of registering the admin access token directly.
 */

const EXISTING_SERIES: SeriesDto = {
  id: 'series-alpha',
  title: 'Alpha Beginnings',
  coverImageKey: null,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  archivedAt: null,
};

describe('SeriesForm (real, 11F-6)', () => {
  beforeEach(() => {
    setAccessTokenProvider(() => ADMIN_ACCESS_TOKEN);
  });

  afterEach(() => {
    setAccessTokenProvider(null);
    vi.restoreAllMocks();
  });

  it('creates a series via the real POST /admin/series and reports the result via onSaved', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    server.use(
      http.post('*/admin/series', async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: 'series-new',
            title: 'Brand New Series',
            coverImageKey: null,
            sortOrder: 0,
            createdAt: '2026-07-25T00:00:00.000Z',
            updatedAt: '2026-07-25T00:00:00.000Z',
            archivedAt: null,
          },
          { status: 201 },
        );
      }),
    );
    const onSaved = vi.fn();

    render(<SeriesForm mode="create" onClose={() => {}} onSaved={onSaved} />);

    fireEvent.change(screen.getByLabelText(/series id/i), {
      target: { value: 'series-new' },
    });
    fireEvent.change(screen.getByLabelText(/title/i), {
      target: { value: 'Brand New Series' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create series/i }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(capturedBody).toMatchObject({
      id: 'series-new',
      title: 'Brand New Series',
    });
    expect(onSaved.mock.calls[0]?.[0]).toMatchObject({ id: 'series-new' });
  });

  it('blocks submission with a client-side error when the id is blank on create, issuing no network request', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<SeriesForm mode="create" onClose={() => {}} onSaved={() => {}} />);

    fireEvent.change(screen.getByLabelText(/title/i), {
      target: { value: 'Missing an id' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create series/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      /series id is required/i,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('surfaces a 409 duplicate-id conflict from the real backend as a clear inline message', async () => {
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
    const onSaved = vi.fn();

    render(<SeriesForm mode="create" onClose={() => {}} onSaved={onSaved} />);

    fireEvent.change(screen.getByLabelText(/series id/i), {
      target: { value: 'series-alpha' },
    });
    fireEvent.change(screen.getByLabelText(/title/i), {
      target: { value: 'Duplicate' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create series/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /already exists/i,
    );
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('pre-fills edit mode from the given series, with the id fixed (not editable)', () => {
    render(
      <SeriesForm
        mode="edit"
        series={EXISTING_SERIES}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    expect(screen.getByLabelText(/title/i)).toHaveValue('Alpha Beginnings');
    expect(screen.getByLabelText(/series id \(fixed\)/i)).toHaveValue(
      'series-alpha',
    );
    expect(screen.getByLabelText(/series id \(fixed\)/i)).toBeDisabled();
  });

  it('edits a series via the real PATCH /admin/series/:id', async () => {
    let capturedBody: Record<string, unknown> | undefined;
    server.use(
      http.patch('*/admin/series/series-alpha', async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          { ...EXISTING_SERIES, title: 'Alpha Renamed' },
          { status: 200 },
        );
      }),
    );
    const onSaved = vi.fn();

    render(
      <SeriesForm
        mode="edit"
        series={EXISTING_SERIES}
        onClose={() => {}}
        onSaved={onSaved}
      />,
    );

    fireEvent.change(screen.getByLabelText(/title/i), {
      target: { value: 'Alpha Renamed' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(capturedBody).toMatchObject({ title: 'Alpha Renamed' });
    // id is immutable and must never be sent in the PATCH body.
    expect(capturedBody).not.toHaveProperty('id');
  });

  it('invokes onClose when Cancel is clicked', () => {
    const onClose = vi.fn();
    render(<SeriesForm mode="create" onClose={onClose} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

/**
 * The poster field's accessible contract. The hint is the only place the UI
 * discloses two real limits of the current backend contract — no upload
 * endpoint, and no way to clear an existing key (see
 * `docs/series-poster-contract-gap.md`) — so its wiring to the input must not
 * be able to break silently.
 */
describe('SeriesForm poster field accessibility', () => {
  it('labels the poster field and describes it with the contract limits', () => {
    render(<SeriesForm mode="create" onClose={() => {}} onSaved={() => {}} />);

    const input = screen.getByLabelText(/poster \/ cover image key/i);

    expect(input).toHaveAccessibleDescription(/not available yet/i);
    expect(input).toHaveAccessibleDescription(
      /clearing this field leaves the current poster unchanged/i,
    );
  });

  it('keeps the field editable and pre-filled from the existing row in edit mode', () => {
    render(
      <SeriesForm
        mode="edit"
        series={{
          ...EXISTING_SERIES,
          coverImageKey: 'covers/series-alpha.jpg',
        }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    expect(screen.getByLabelText(/poster \/ cover image key/i)).toHaveValue(
      'covers/series-alpha.jpg',
    );
  });
});
