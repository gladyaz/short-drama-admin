import { useCallback, useState, type FormEvent } from 'react';
import {
  ApiError,
  createSeries,
  updateSeries,
  type SeriesDto,
  type SeriesWithCoverDto,
} from '../../lib/api';
import { Button } from '../ui/Button';
import { FormActionBar } from '../ui/FormActionBar';
import {
  SeriesPosterManager,
  type PosterActivity,
} from './SeriesPosterManager';

export interface SeriesFormValues {
  id: string;
  title: string;
  sortOrder: string;
}

function initialValues(series?: SeriesWithCoverDto): SeriesFormValues {
  if (!series) {
    return { id: '', title: '', sortOrder: '' };
  }
  return {
    id: series.id,
    title: series.title,
    sortOrder: String(series.sortOrder),
  };
}

interface SeriesFormProps {
  mode: 'create' | 'edit';
  /** Required when `mode === 'edit'`, to pre-fill and to target `updateSeries`. */
  series?: SeriesWithCoverDto;
  onClose: () => void;
  /** Called with the created/updated row once the real backend call succeeds. */
  onSaved: (series: SeriesDto) => void;
  /**
   * Called after a poster upload/removal succeeds. Separate from `onSaved`
   * because poster changes are their own immediate backend transactions — they
   * do not wait for, and are not part of, this form's Save.
   */
  onCoverChanged?: (series: SeriesWithCoverDto) => void;
  /** Injectable upload adapter, forwarded to the poster manager for tests. */
  posterUploadAdapter?: SeriesPosterManagerAdapter;
}

type SeriesPosterManagerAdapter = React.ComponentProps<
  typeof SeriesPosterManager
>['uploadAdapter'];

/**
 * Validates the fields the form actually collects against the same
 * constraints the backend DTOs apply (`CreateSeriesDto`/`UpdateSeriesDto`),
 * so an obviously-invalid submission never reaches the network. The backend
 * remains the source of truth — its own `400`/`409` responses are still
 * surfaced (see `handleSubmit`) for anything this client-side check doesn't
 * catch.
 */
function validate(
  mode: 'create' | 'edit',
  values: SeriesFormValues,
): string | null {
  if (mode === 'create' && values.id.trim().length === 0) {
    return 'Series ID is required.';
  }
  if (mode === 'create' && values.id.trim().length > 200) {
    return 'Series ID must be 200 characters or fewer.';
  }
  if (values.title.trim().length === 0) {
    return 'Title is required.';
  }
  if (values.title.trim().length > 200) {
    return 'Title must be 200 characters or fewer.';
  }
  if (values.sortOrder.trim().length > 0) {
    const parsed = Number(values.sortOrder);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return 'Sort order must be a whole number of 0 or greater.';
    }
  }
  return null;
}

/**
 * Series create/edit form — REAL as of Slice #4 (work unit 11F-6), against
 * `POST /admin/series` / `PATCH /admin/series/:id`. A duplicate `id` on
 * create surfaces the backend's `409 SERIES_ALREADY_EXISTS` as a clear
 * inline message rather than a generic failure.
 */
export function SeriesForm({
  mode,
  series,
  onClose,
  onSaved,
  onCoverChanged,
  posterUploadAdapter,
}: SeriesFormProps) {
  const [values, setValues] = useState<SeriesFormValues>(initialValues(series));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  /**
   * Poster changes are their own immediate backend transactions, so this form
   * must never close out from under one. `isBusy` blocks Save/Cancel while a
   * poster request is in flight; `hasPendingSelection` drives a visible
   * warning, because closing the form would otherwise discard a staged image
   * with no trace.
   */
  const [posterActivity, setPosterActivity] = useState<PosterActivity>({
    isBusy: false,
    hasPendingSelection: false,
  });

  // Stable identity: the panel reports activity from an effect that lists this
  // callback in its deps, so an inline arrow here would re-run it every render.
  const handlePosterActivityChange = useCallback(
    (isBusy: boolean, hasPendingSelection: boolean) => {
      setPosterActivity((current) =>
        current.isBusy === isBusy &&
        current.hasPendingSelection === hasPendingSelection
          ? current
          : { isBusy, hasPendingSelection },
      );
    },
    [],
  );

  function handleChange<K extends keyof SeriesFormValues>(
    field: K,
    value: SeriesFormValues[K],
  ): void {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setError(null);

    const validationError = validate(mode, values);
    if (validationError) {
      setError(validationError);
      return;
    }

    const trimmedSortOrder = values.sortOrder.trim();

    // `coverImageKey` is deliberately NOT part of this form's payload. A
    // poster is set through the verified presign/upload/complete flow
    // (`SeriesPosterManager`) and cleared through that same panel's explicit
    // `{ coverImageKey: null }` PATCH — never by hand-typing a storage key.
    setIsSaving(true);
    try {
      const result =
        mode === 'edit' && series
          ? await updateSeries(series.id, {
              title: values.title.trim(),
              sortOrder:
                trimmedSortOrder.length > 0
                  ? Number(trimmedSortOrder)
                  : undefined,
            })
          : await createSeries({
              id: values.id.trim(),
              title: values.title.trim(),
              sortOrder:
                trimmedSortOrder.length > 0
                  ? Number(trimmedSortOrder)
                  : undefined,
            });
      onSaved(result);
    } catch (submitError) {
      if (
        submitError instanceof ApiError &&
        submitError.code === 'SERIES_ALREADY_EXISTS'
      ) {
        setError(
          `A series with id "${values.id.trim()}" already exists. Choose a different id.`,
        );
      } else if (submitError instanceof ApiError) {
        setError(submitError.message);
      } else {
        setError('Could not save the series. Try again.');
      }
    } finally {
      setIsSaving(false);
    }
  }

  const heading =
    mode === 'create' ? 'New series' : `Edit ${series?.title ?? 'series'}`;
  const submitLabel = mode === 'create' ? 'Create series' : 'Save changes';

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text">{heading}</h2>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        {mode === 'create' ? (
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="series-id"
              className="text-sm font-medium text-text"
            >
              Series ID
            </label>
            <input
              id="series-id"
              value={values.id}
              onChange={(event) => handleChange('id', event.target.value)}
              disabled={isSaving}
              placeholder="series-104"
              className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
            />
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-text">Series ID</span>
            <input
              value={values.id}
              disabled
              readOnly
              aria-label="Series ID (fixed)"
              className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text-muted disabled:cursor-not-allowed"
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="series-title"
            className="text-sm font-medium text-text"
          >
            Title
          </label>
          <input
            id="series-title"
            value={values.title}
            onChange={(event) => handleChange('title', event.target.value)}
            disabled={isSaving}
            className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        {/* The raw `coverImageKey` input this form used to expose is gone: the
            backend now offers a verified upload flow, so asking an admin to
            hand-type an opaque R2 key would be strictly worse and could set a
            key pointing at no real object. Backend support for the field is
            untouched — this is a UX decision only. */}
        {mode === 'edit' && series ? (
          <SeriesPosterManager
            series={series}
            onCoverChanged={(updated) => onCoverChanged?.(updated)}
            onActivityChange={handlePosterActivityChange}
            uploadAdapter={posterUploadAdapter}
          />
        ) : (
          <p className="rounded-md border border-dashed border-border bg-background p-3 text-xs text-text-secondary">
            Create the series first, then reopen it to upload a poster — the
            upload has to be attached to a series that already exists.
          </p>
        )}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="series-sort-order"
            className="text-sm font-medium text-text"
          >
            Sort order (optional)
          </label>
          <input
            id="series-sort-order"
            type="number"
            min={0}
            value={values.sortOrder}
            onChange={(event) => handleChange('sortOrder', event.target.value)}
            disabled={isSaving}
            className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        {error ? (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        ) : null}

        {/* A staged poster is real work that closing this form would throw
            away. Saying so is the difference between an informed choice and a
            silent loss — the panel's own status says the image is unsaved,
            but the operator's eyes are on the primary button down here. */}
        {posterActivity.hasPendingSelection ? (
          <p className="text-xs text-warning">
            You picked a poster image but have not uploaded it yet. Save changes
            and Cancel both close this form and discard it — upload it first to
            keep it.
          </p>
        ) : null}

        {/* Visible, not a `title` tooltip: browsers fire hover inconsistently
            on disabled controls, and `title` is not announced on an element
            that already has a text label. */}
        {posterActivity.isBusy ? (
          <p className="text-xs text-text-secondary">
            Waiting for the poster change to finish before this form can be
            saved.
          </p>
        ) : null}

        <FormActionBar>
          <Button type="submit" disabled={isSaving || posterActivity.isBusy}>
            {isSaving ? 'Saving…' : submitLabel}
          </Button>
          {/* Cancel stays live even while a poster request is in flight.
              `apiFetch` has no timeout, so disabling it would leave a stalled
              presign/complete with no escape but a browser reload. Closing is
              safe: unmounting aborts the transfer and suppresses every
              post-hoc state write and the complete call. */}
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={isSaving}
          >
            Cancel
          </Button>
        </FormActionBar>
      </form>
    </div>
  );
}
