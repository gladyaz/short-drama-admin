import { useState, type FormEvent } from 'react';
import {
  ApiError,
  updateMediaMetadata,
  type AdminMediaDto,
} from '../../lib/api';

export interface EpisodeMetadataFormValues {
  title: string;
  category: string;
  channelName: string;
  caption: string;
  sourceLanguage: string;
  episodeNumber: string;
  hasEmbeddedIndonesianSubtitle: boolean;
}

interface EpisodeMetadataFormProps {
  episode: AdminMediaDto;
  onClose: () => void;
  /** Called with the updated row once the real PATCH succeeds. */
  onSaved: (updated: AdminMediaDto) => void;
}

/**
 * Client-side required-field/shape checks mirroring `UpdateMediaMetadataDto`
 * (all 7 fields always sent as a full replacement from this form, so the
 * "at least one field" rule can never be hit here). Anything this check
 * doesn't catch (e.g. an exact length ceiling) is still caught by the real
 * backend 400 and surfaced via `handleSubmit`.
 */
function validate(values: EpisodeMetadataFormValues): string | null {
  if (values.title.trim().length === 0) {
    return 'Title is required.';
  }
  if (values.category.trim().length === 0) {
    return 'Category is required.';
  }
  if (values.channelName.trim().length === 0) {
    return 'Channel name is required.';
  }
  if (values.caption.trim().length === 0) {
    return 'Caption is required.';
  }
  if (values.sourceLanguage.trim().length === 0) {
    return 'Source language is required.';
  }
  const episodeNumber = Number(values.episodeNumber);
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    return 'Episode number must be a positive whole number.';
  }
  return null;
}

/**
 * Episode metadata edit form — REAL as of Slice #4 (work unit 11F-6), against
 * `PATCH /admin/media/:id`. A duplicate `(seriesId, episodeNumber)` within
 * the same series surfaces the backend's `409 DUPLICATE_EPISODE_NUMBER` as a
 * clear inline message, and an invalid field surfaces its `400` message the
 * same way — this form never fabricates a success.
 */
export function EpisodeMetadataForm({
  episode,
  onClose,
  onSaved,
}: EpisodeMetadataFormProps) {
  const [values, setValues] = useState<EpisodeMetadataFormValues>({
    title: episode.title,
    category: episode.category,
    channelName: episode.channelName,
    caption: episode.caption,
    sourceLanguage: episode.sourceLanguage,
    episodeNumber: String(episode.episodeNumber),
    hasEmbeddedIndonesianSubtitle: episode.hasEmbeddedIndonesianSubtitle,
  });
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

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
    setError(null);

    const validationError = validate(values);
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSaving(true);
    try {
      const updated = await updateMediaMetadata(episode.id, {
        title: values.title.trim(),
        category: values.category.trim(),
        channelName: values.channelName.trim(),
        caption: values.caption.trim(),
        sourceLanguage: values.sourceLanguage.trim(),
        episodeNumber: Number(values.episodeNumber),
        hasEmbeddedIndonesianSubtitle: values.hasEmbeddedIndonesianSubtitle,
      });
      onSaved(updated);
    } catch (submitError) {
      if (
        submitError instanceof ApiError &&
        submitError.code === 'DUPLICATE_EPISODE_NUMBER'
      ) {
        setError(
          `Episode number ${values.episodeNumber} is already used by another episode in this series.`,
        );
      } else if (submitError instanceof ApiError) {
        setError(submitError.message);
      } else {
        setError('Could not save changes. Try again.');
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text">
          Edit metadata — {episode.title}
        </h2>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="grid gap-4 sm:grid-cols-2">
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
              disabled={isSaving}
              className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="episode-number"
              className="text-sm font-medium text-text"
            >
              Episode number
            </label>
            <input
              id="episode-number"
              type="number"
              min={1}
              value={values.episodeNumber}
              onChange={(event) =>
                handleChange('episodeNumber', event.target.value)
              }
              disabled={isSaving}
              className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
            />
          </div>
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
            disabled={isSaving}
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
            disabled={isSaving}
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
            disabled={isSaving}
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
            disabled={isSaving}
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
            disabled={isSaving}
            className="h-4 w-4 rounded border-border"
          />
          Has embedded Indonesian subtitle
        </label>

        {error ? (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        ) : null}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-text transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? 'Saving…' : 'Save changes'}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-md border border-border px-4 py-2 text-sm font-medium text-text transition-colors hover:bg-surface-muted"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
