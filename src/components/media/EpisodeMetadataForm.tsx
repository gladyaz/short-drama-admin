import { useState, type FormEvent } from 'react';
import { updateMediaMetadata, type VideoResponseDto } from '../../lib/api';
import { ContractOnlyBadge } from '../ContractOnlyBadge';

export interface EpisodeMetadataFormValues {
  title: string;
  category: string;
  channelName: string;
  caption: string;
  sourceLanguage: string;
  hasEmbeddedIndonesianSubtitle: boolean;
}

const CONTRACT_DETAIL =
  'Episode metadata editing has no backend endpoint yet (no metadata PATCH). This form is contract-only.';

const NOT_AVAILABLE_NOTICE =
  'Not available yet — there is no backend endpoint for episode metadata editing. Nothing was saved.';

interface EpisodeMetadataFormProps {
  episode: VideoResponseDto;
  onClose: () => void;
}

/**
 * Episode metadata edit form UI — CONTRACT-ONLY (11C-A5).
 *
 * The backend has no metadata `PATCH` endpoint (see `DECISIONS.md`), so this
 * form is visibly badged via {@link ContractOnlyBadge} and its submit
 * control is disabled with an explanatory tooltip. `onSubmit` is also
 * defensively wired to the contract-only `updateMediaMetadata` seam
 * (`src/lib/api/media-metadata.ts`), which never issues a network request
 * and always rejects — so even a direct/programmatic form submission
 * (bypassing the disabled button) can only ever show a "not available"
 * notice, never a fabricated success. Mirrors `SeriesForm` (11C-A4) exactly.
 */
export function EpisodeMetadataForm({
  episode,
  onClose,
}: EpisodeMetadataFormProps) {
  const [values, setValues] = useState<EpisodeMetadataFormValues>({
    title: episode.title,
    category: episode.category,
    channelName: episode.channelName,
    caption: episode.caption,
    sourceLanguage: episode.sourceLanguage,
    hasEmbeddedIndonesianSubtitle: episode.hasEmbeddedIndonesianSubtitle,
  });
  const [notice, setNotice] = useState<string | null>(null);

  function handleChange<K extends keyof EpisodeMetadataFormValues>(
    field: K,
    value: EpisodeMetadataFormValues[K],
  ): void {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setNotice(null);
    try {
      await updateMediaMetadata(episode.id, values);
      // Unreachable today: the contract-only seam above always rejects, so
      // this branch can never render a fabricated success message.
    } catch {
      setNotice(NOT_AVAILABLE_NOTICE);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text">
          Edit metadata — {episode.title}
        </h2>
        <ContractOnlyBadge detail={CONTRACT_DETAIL} />
      </div>

      <p className="mb-4 text-sm text-text-secondary">
        Episode metadata editing has no backend endpoint yet — the fields below
        are illustrative only. Submitting will not change anything.
      </p>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="episode-title"
            className="text-sm font-medium text-text"
          >
            Title
          </label>
          <input
            id="episode-title"
            value={values.title}
            onChange={(event) => handleChange('title', event.target.value)}
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="episode-category"
            className="text-sm font-medium text-text"
          >
            Category
          </label>
          <input
            id="episode-category"
            value={values.category}
            onChange={(event) => handleChange('category', event.target.value)}
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="episode-channel"
            className="text-sm font-medium text-text"
          >
            Channel name
          </label>
          <input
            id="episode-channel"
            value={values.channelName}
            onChange={(event) =>
              handleChange('channelName', event.target.value)
            }
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="episode-caption"
            className="text-sm font-medium text-text"
          >
            Caption
          </label>
          <textarea
            id="episode-caption"
            value={values.caption}
            onChange={(event) => handleChange('caption', event.target.value)}
            rows={3}
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="episode-source-language"
            className="text-sm font-medium text-text"
          >
            Source language
          </label>
          <input
            id="episode-source-language"
            value={values.sourceLanguage}
            onChange={(event) =>
              handleChange('sourceLanguage', event.target.value)
            }
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-text">
          <input
            type="checkbox"
            checked={values.hasEmbeddedIndonesianSubtitle}
            onChange={(event) =>
              handleChange(
                'hasEmbeddedIndonesianSubtitle',
                event.target.checked,
              )
            }
            className="h-4 w-4 rounded border-border"
          />
          Has embedded Indonesian subtitle
        </label>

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
            Save changes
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
