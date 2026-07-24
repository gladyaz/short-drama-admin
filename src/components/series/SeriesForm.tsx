import { useState, type FormEvent } from 'react';
import { createSeries, updateSeries } from '../../lib/api';
import type { AdminSeriesSummary } from '../../lib/series/group-videos';
import { ContractOnlyBadge } from '../ContractOnlyBadge';

export interface SeriesFormValues {
  title: string;
  category: string;
  channelName: string;
  description: string;
}

const EMPTY_VALUES: SeriesFormValues = {
  title: '',
  category: '',
  channelName: '',
  description: '',
};

const CONTRACT_DETAIL =
  'Series management has no backend endpoint yet. This form is contract-only until a series-create/update API exists.';

const NOT_AVAILABLE_NOTICE =
  'Not available yet — there is no backend endpoint for series management. Nothing was saved.';

interface SeriesFormProps {
  mode: 'create' | 'edit';
  /** Required when `mode === 'edit'`, to pre-fill and to target `updateSeries`. */
  series?: AdminSeriesSummary;
  onClose: () => void;
}

/**
 * Series create/edit form UI — CONTRACT-ONLY (11C-A4).
 *
 * The backend has no series-CRUD endpoint (see `DECISIONS.md`), so this form
 * is visibly badged via {@link ContractOnlyBadge} and its submit control is
 * disabled with an explanatory tooltip. The `onSubmit` handler is also
 * defensively wired to the contract-only `createSeries`/`updateSeries` seam
 * (`src/lib/api/series.ts`), which never issues a network request and always
 * rejects — so even a direct/programmatic form submission (bypassing the
 * disabled button) can only ever show a "not available" notice, never a
 * fabricated success.
 */
export function SeriesForm({ mode, series, onClose }: SeriesFormProps) {
  const [values, setValues] = useState<SeriesFormValues>(
    series
      ? {
          title: series.title,
          category: series.category,
          channelName: series.channelName,
          description: '',
        }
      : EMPTY_VALUES,
  );
  const [notice, setNotice] = useState<string | null>(null);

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
    setNotice(null);
    try {
      if (mode === 'edit' && series) {
        await updateSeries(series.id, values);
      } else {
        await createSeries(values);
      }
      // Unreachable today: the contract-only seam above always rejects, so
      // this branch can never render a fabricated success message.
    } catch {
      setNotice(NOT_AVAILABLE_NOTICE);
    }
  }

  const heading =
    mode === 'create' ? 'New series' : `Edit ${series?.title ?? 'series'}`;
  const submitLabel = mode === 'create' ? 'Create series' : 'Save changes';

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text">{heading}</h2>
        <ContractOnlyBadge detail={CONTRACT_DETAIL} />
      </div>

      <p className="mb-4 text-sm text-text-secondary">
        Series management has no backend endpoint yet — the fields below are
        illustrative only. Submitting will not create or update anything.
      </p>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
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
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="series-category"
            className="text-sm font-medium text-text"
          >
            Category
          </label>
          <input
            id="series-category"
            value={values.category}
            onChange={(event) => handleChange('category', event.target.value)}
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="series-channel"
            className="text-sm font-medium text-text"
          >
            Channel name
          </label>
          <input
            id="series-channel"
            value={values.channelName}
            onChange={(event) =>
              handleChange('channelName', event.target.value)
            }
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="series-description"
            className="text-sm font-medium text-text"
          >
            Description
          </label>
          <textarea
            id="series-description"
            value={values.description}
            onChange={(event) =>
              handleChange('description', event.target.value)
            }
            rows={3}
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        {notice ? (
          <p role="status" className="text-sm text-warning">
            {notice}
          </p>
        ) : null}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled
            title={CONTRACT_DETAIL}
            className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-text transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitLabel}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border px-4 py-2 text-sm font-medium text-text transition-colors hover:bg-surface-muted"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
