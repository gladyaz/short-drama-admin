/**
 * Series CRUD — CONTRACT-ONLY (11C-A4).
 *
 * The backend has NO series entity and NO series-create/edit endpoint (see
 * `DECISIONS.md`, "Phase 11 credential-independent Slice #2 approved..." —
 * series CRUD is explicitly listed as not-yet-built). `SeriesForm`
 * (`src/components/series/SeriesForm.tsx`) renders a badged, contract-only
 * form and wires it to the functions below purely so a future real
 * implementation has an obvious, already-typed seam to drop into.
 *
 * Both functions deliberately:
 *   - never call `apiFetch` / issue any network request, and
 *   - never resolve successfully (they always reject with
 *     {@link SeriesApiNotImplementedError}),
 * so the UI can never fabricate a "series created/updated" success state.
 * When a real endpoint is built, replace the body of each function with the
 * real `apiFetch` call against the real request/response DTOs and delete
 * `SeriesApiNotImplementedError`.
 */

export interface SeriesFormInput {
  title: string;
  category: string;
  channelName: string;
  description: string;
}

export class SeriesApiNotImplementedError extends Error {
  constructor() {
    super(
      'Series management has no backend endpoint yet — this form is contract-only.',
    );
    this.name = 'SeriesApiNotImplementedError';
    Object.setPrototypeOf(this, SeriesApiNotImplementedError.prototype);
  }
}

/** Contract-only seam for a future `POST /admin/series` (does not exist). */
export function createSeries(input: SeriesFormInput): Promise<never> {
  void input;
  return Promise.reject(new SeriesApiNotImplementedError());
}

/** Contract-only seam for a future `PATCH /admin/series/:id` (does not exist). */
export function updateSeries(
  id: string,
  input: SeriesFormInput,
): Promise<never> {
  void id;
  void input;
  return Promise.reject(new SeriesApiNotImplementedError());
}
