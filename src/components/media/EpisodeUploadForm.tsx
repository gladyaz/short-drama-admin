import { useState, type FormEvent } from 'react';
import { createMediaUploadDraft } from '../../lib/api';
import { ContractOnlyBadge } from '../ContractOnlyBadge';

export interface EpisodeUploadFormValues {
  seriesId: string;
  title: string;
  episodeNumber: string;
  channelName: string;
  caption: string;
  category: string;
  sourceLanguage: string;
  hasEmbeddedIndonesianSubtitle: boolean;
}

const EMPTY_VALUES: EpisodeUploadFormValues = {
  seriesId: '',
  title: '',
  episodeNumber: '',
  channelName: '',
  caption: '',
  category: '',
  sourceLanguage: 'id',
  hasEmbeddedIndonesianSubtitle: true,
};

const CONTRACT_DETAIL =
  'File selection, the real POST /admin/media draft-create call, and the mock upload adapter all land in 11C-A6. Nothing here uploads or creates anything yet.';

const NOT_AVAILABLE_NOTICE =
  'Not available yet — file selection and the real upload flow land in 11C-A6. Nothing was uploaded or created.';

interface EpisodeUploadFormProps {
  onClose: () => void;
}

/**
 * New-episode upload form UI — CONTRACT-ONLY for this work unit (11C-A5).
 *
 * Unlike the Series create/edit form (no backend endpoint at all) or the
 * episode metadata form (no `PATCH`), `POST /admin/media` DOES exist on the
 * backend. This form intentionally does not call it yet: it exists here only
 * to show the metadata fields a real upload would collect (mirroring
 * `CreateMediaUploadDto` — see `short-drama-backend/src/media/dto/
 * create-media-upload.dto.ts`) plus a placeholder for file selection. The
 * real draft-create call, file picker, extension/size validation, and the
 * mock upload adapter (progress/retry/cancel) are explicitly scoped to
 * 11C-A6. The submit control is disabled, and the handler is defensively
 * wired to the contract-only `createMediaUploadDraft` seam
 * (`src/lib/api/media-upload.ts`), which never issues a network request and
 * always rejects — so even a direct/programmatic submission can only ever
 * show a "not available" notice, never a fabricated success.
 */
export function EpisodeUploadForm({ onClose }: EpisodeUploadFormProps) {
  const [values, setValues] = useState<EpisodeUploadFormValues>(EMPTY_VALUES);
  const [notice, setNotice] = useState<string | null>(null);

  function handleChange<K extends keyof EpisodeUploadFormValues>(
    field: K,
    value: EpisodeUploadFormValues[K],
  ): void {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setNotice(null);
    try {
      await createMediaUploadDraft({
        seriesId: values.seriesId,
        title: values.title,
        episodeNumber: Number(values.episodeNumber) || 0,
        channelName: values.channelName,
        caption: values.caption,
        category: values.category,
        sourceLanguage: values.sourceLanguage,
        hasEmbeddedIndonesianSubtitle: values.hasEmbeddedIndonesianSubtitle,
        contentType: 'video/mp4',
      });
      // Unreachable today: the contract-only seam above always rejects, so
      // this branch can never render a fabricated success message.
    } catch {
      setNotice(NOT_AVAILABLE_NOTICE);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text">New episode</h2>
        <ContractOnlyBadge
          label="Upload lands in 11C-A6"
          detail={CONTRACT_DETAIL}
        />
      </div>

      <p className="mb-4 text-sm text-text-secondary">
        This mirrors the fields a real upload (
        <code className="text-text">POST /admin/media</code>) would collect.
        File selection and the mock upload adapter are not wired yet —
        submitting will not create or upload anything.
      </p>

      <div
        aria-hidden="true"
        className="mb-4 flex flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border bg-background px-4 py-8 text-center text-sm text-text-muted"
      >
        <span>File selection coming in 11C-A6</span>
        <span className="text-xs">
          (MP4 picker, extension + size validation, mock upload adapter)
        </span>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="upload-series-id"
              className="text-sm font-medium text-text"
            >
              Series ID
            </label>
            <input
              id="upload-series-id"
              value={values.seriesId}
              onChange={(event) => handleChange('seriesId', event.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="upload-episode-number"
              className="text-sm font-medium text-text"
            >
              Episode number
            </label>
            <input
              id="upload-episode-number"
              type="number"
              min={1}
              value={values.episodeNumber}
              onChange={(event) =>
                handleChange('episodeNumber', event.target.value)
              }
              className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="upload-title"
            className="text-sm font-medium text-text"
          >
            Title
          </label>
          <input
            id="upload-title"
            value={values.title}
            onChange={(event) => handleChange('title', event.target.value)}
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="upload-channel"
              className="text-sm font-medium text-text"
            >
              Channel name
            </label>
            <input
              id="upload-channel"
              value={values.channelName}
              onChange={(event) =>
                handleChange('channelName', event.target.value)
              }
              className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="upload-category"
              className="text-sm font-medium text-text"
            >
              Category
            </label>
            <input
              id="upload-category"
              value={values.category}
              onChange={(event) => handleChange('category', event.target.value)}
              className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="upload-caption"
            className="text-sm font-medium text-text"
          >
            Caption
          </label>
          <textarea
            id="upload-caption"
            value={values.caption}
            onChange={(event) => handleChange('caption', event.target.value)}
            rows={3}
            className="rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="upload-source-language"
            className="text-sm font-medium text-text"
          >
            Source language
          </label>
          <input
            id="upload-source-language"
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
            Create draft &amp; start upload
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
