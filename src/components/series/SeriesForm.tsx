import { useState, type FormEvent } from 'react';
import {
  ApiError,
  createSeries,
  updateSeries,
  type SeriesDto,
} from '../../lib/api';
import { Button } from '../ui/Button';
import { FormActionBar } from '../ui/FormActionBar';

export interface SeriesFormValues {
  id: string;
  title: string;
  coverImageKey: string;
  sortOrder: string;
}

function initialValues(series?: SeriesDto): SeriesFormValues {
  if (!series) {
    return { id: '', title: '', coverImageKey: '', sortOrder: '' };
  }
  return {
    id: series.id,
    title: series.title,
    coverImageKey: series.coverImageKey ?? '',
    sortOrder: String(series.sortOrder),
  };
}

interface SeriesFormProps {
  mode: 'create' | 'edit';
  /** Required when `mode === 'edit'`, to pre-fill and to target `updateSeries`. */
  series?: SeriesDto;
  onClose: () => void;
  /** Called with the created/updated row once the real backend call succeeds. */
  onSaved: (series: SeriesDto) => void;
}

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
  if (values.coverImageKey.trim().length > 500) {
    return 'Cover image key must be 500 characters or fewer.';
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
}: SeriesFormProps) {
  const [values, setValues] = useState<SeriesFormValues>(initialValues(series));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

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

    const trimmedCover = values.coverImageKey.trim();
    const trimmedSortOrder = values.sortOrder.trim();

    setIsSaving(true);
    try {
      const result =
        mode === 'edit' && series
          ? await updateSeries(series.id, {
              title: values.title.trim(),
              coverImageKey: trimmedCover.length > 0 ? trimmedCover : undefined,
              sortOrder:
                trimmedSortOrder.length > 0
                  ? Number(trimmedSortOrder)
                  : undefined,
            })
          : await createSeries({
              id: values.id.trim(),
              title: values.title.trim(),
              coverImageKey: trimmedCover.length > 0 ? trimmedCover : undefined,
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

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="series-cover-image-key"
            className="text-sm font-medium text-text"
          >
            Poster / cover image key (optional)
          </label>
          <input
            id="series-cover-image-key"
            value={values.coverImageKey}
            onChange={(event) =>
              handleChange('coverImageKey', event.target.value)
            }
            disabled={isSaving}
            placeholder="e.g. covers/series-104.jpg"
            aria-describedby="series-cover-image-key-hint"
            className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
          {/* Truthful about the current contract on both counts: this field
              points at an object that must ALREADY exist in storage (the
              backend exposes no series-scoped upload endpoint), and an emptied
              field is sent as `undefined`, i.e. omitted from the PATCH — the
              backend has no documented way to CLEAR `coverImageKey`, so
              blanking this input cannot remove a poster and must not look like
              it does. See `docs/series-poster-contract-gap.md`. */}
          <p
            id="series-cover-image-key-hint"
            className="text-xs text-text-muted"
          >
            Storage key of poster artwork that already exists in object storage.
            Uploading artwork from this dashboard is not available yet — the
            backend has no series poster upload endpoint. Clearing this field
            leaves the current poster unchanged; removing a poster is not
            supported yet either.
          </p>
        </div>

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

        <FormActionBar>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? 'Saving…' : submitLabel}
          </Button>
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
