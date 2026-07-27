import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ApiError,
  createMediaUpload,
  type AdminMediaDto,
  type PresignedUploadDto,
} from '../../lib/api';
import { ADMIN_ROLE, can } from '../../lib/auth/capabilities';
import {
  formatFileSize,
  validateUploadFile,
} from '../../lib/media/file-validation';
import {
  MockUploadAdapter,
  UploadCancelledError,
  type UploadAdapter,
} from '../../lib/upload/upload-adapter';
import { ContractOnlyBadge } from '../ContractOnlyBadge';
import { Button } from '../ui/Button';
import { FormActionBar } from '../ui/FormActionBar';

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

const SIMULATED_UPLOAD_DETAIL =
  'POST /admin/media (draft-create) is real and admin-guarded. The byte transfer to the presigned URL it returns is performed by a mock adapter — no real bytes are ever sent to the backend or to any object storage in this environment. Real storage integration (R2) is required before a draft can progress past the draft lifecycle state.';

const SELECT_FILE_MESSAGE = 'Select an MP4 file to upload.';

/**
 * Once a draft has been created, the byte transfer never claims the media is
 * `ready`, `published`, or otherwise live — only that the (real) draft
 * record exists and the (simulated) transfer finished or not. Deliberately
 * avoids the words "ready"/"published"/"live" entirely so no automated or
 * manual reading of this copy could be mistaken for a real state change.
 */
function successMessage(media: AdminMediaDto): string {
  return `Draft created and the simulated byte transfer finished. Lifecycle state remains "${media.lifecycleState}" — no real bytes were sent to any server or object storage, and nothing here calls complete-upload or publish.`;
}

type UploadPhase =
  | 'idle'
  | 'creating-draft'
  | 'uploading'
  | 'succeeded'
  | 'cancelled'
  | 'failed';

interface EpisodeUploadFormProps {
  onClose: () => void;
  /**
   * Injectable for tests, and the seam a future real presigned-PUT adapter
   * (11B-3-real) would replace. Defaults to a fresh {@link MockUploadAdapter}.
   */
  uploadAdapter?: UploadAdapter;
  /**
   * The current session's `GET /admin/whoami` role (11C-R5), used to gate the
   * "Create draft & start upload" submit behind `can('media:upload', role)`.
   * Optional and defaults to `"admin"` so every existing render of this form
   * (which never passed a role before this slice) keeps the submit visible,
   * unchanged. The real caller (`MediaPage`) always passes the real
   * `useAuth().role` — omitting it is a test-only convenience.
   */
  role?: string | null;
}

function validateMetadataValues(
  values: EpisodeUploadFormValues,
): string | null {
  if (values.seriesId.trim().length === 0) {
    return 'Series ID is required.';
  }
  if (values.title.trim().length === 0) {
    return 'Title is required.';
  }
  const episodeNumber = Number(values.episodeNumber);
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    return 'Episode number must be a positive whole number.';
  }
  if (values.channelName.trim().length === 0) {
    return 'Channel name is required.';
  }
  if (values.caption.trim().length === 0) {
    return 'Caption is required.';
  }
  if (values.category.trim().length === 0) {
    return 'Category is required.';
  }
  if (values.sourceLanguage.trim().length === 0) {
    return 'Source language is required.';
  }
  return null;
}

/**
 * New-episode upload form (11C-A6).
 *
 * REAL: draft-create (`POST /admin/media`, via `createMediaUpload`) — a
 * genuine admin-guarded backend call that creates a genuine `draft` media
 * row and a genuine presigned upload URL.
 *
 * SIMULATED (badged): the byte transfer to that presigned URL, performed by
 * a `MockUploadAdapter` (`src/lib/upload/upload-adapter.ts`) with
 * progress/cancel/retry. No real bytes are ever sent anywhere, and this
 * form never calls `complete-upload` or `publish` — a real `complete-upload`
 * would legitimately fail with no object ever having landed at the
 * presigned key, so this deliberately does not paper over that.
 */
export function EpisodeUploadForm({
  onClose,
  uploadAdapter,
  role = ADMIN_ROLE,
}: EpisodeUploadFormProps) {
  const adapterRef = useRef<UploadAdapter>(
    uploadAdapter ?? new MockUploadAdapter(),
  );
  const canUpload = can('media:upload', role);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [values, setValues] = useState<EpisodeUploadFormValues>(EMPTY_VALUES);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const [phase, setPhase] = useState<UploadPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [draftMedia, setDraftMedia] = useState<AdminMediaDto | null>(null);
  const [presignedUpload, setPresignedUpload] =
    useState<PresignedUploadDto | null>(null);

  function handleChange<K extends keyof EpisodeUploadFormValues>(
    field: K,
    value: EpisodeUploadFormValues[K],
  ): void {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const selected = event.target.files?.[0] ?? null;
    if (!selected) {
      setFile(null);
      setFileError(null);
      return;
    }
    const result = validateUploadFile(selected);
    if (!result.valid) {
      setFile(null);
      setFileError(result.reason ?? 'Invalid file.');
      // Reset the native input so re-selecting the same rejected file still fires onChange.
      event.target.value = '';
      return;
    }
    setFile(selected);
    setFileError(null);
  }

  async function runUpload(url: string, uploadFile: File): Promise<void> {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setPhase('uploading');
    setProgress(0);
    try {
      await adapterRef.current.upload({
        url,
        file: uploadFile,
        signal: controller.signal,
        onProgress: (event) => setProgress(event.percent),
      });
      setPhase('succeeded');
    } catch (error) {
      if (error instanceof UploadCancelledError) {
        setPhase('cancelled');
      } else {
        setPhase('failed');
      }
    } finally {
      abortControllerRef.current = null;
    }
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    // Defense in depth: the submit button itself is already hidden when
    // `!canUpload` (11C-R5), but a bare `<form>` can still fire `onSubmit`
    // via Enter-in-a-text-field even with no submit button rendered.
    if (!canUpload) {
      return;
    }
    setDraftError(null);
    setMetadataError(null);

    if (!file) {
      setFileError((current) => current ?? SELECT_FILE_MESSAGE);
      return;
    }
    const fileValidation = validateUploadFile(file);
    if (!fileValidation.valid) {
      setFileError(fileValidation.reason ?? 'Invalid file.');
      return;
    }
    const metadataIssue = validateMetadataValues(values);
    if (metadataIssue) {
      setMetadataError(metadataIssue);
      return;
    }

    setPhase('creating-draft');
    try {
      const response = await createMediaUpload({
        seriesId: values.seriesId.trim(),
        title: values.title.trim(),
        episodeNumber: Number(values.episodeNumber),
        channelName: values.channelName.trim(),
        caption: values.caption.trim(),
        category: values.category.trim(),
        sourceLanguage: values.sourceLanguage.trim(),
        hasEmbeddedIndonesianSubtitle: values.hasEmbeddedIndonesianSubtitle,
        contentType: file.type || 'video/mp4',
      });
      setDraftMedia(response.media);
      setPresignedUpload(response.upload);
      await runUpload(response.upload.url, file);
    } catch (error) {
      setPhase('idle');
      setDraftError(
        error instanceof ApiError
          ? error.message
          : 'Could not create the draft media record. Try again.',
      );
    }
  }

  function handleCancelUpload(): void {
    abortControllerRef.current?.abort();
  }

  async function handleRetry(): Promise<void> {
    if (!presignedUpload || !file) {
      return;
    }
    await runUpload(presignedUpload.url, file);
  }

  const isCreatingDraft = phase === 'creating-draft';

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text">New episode</h2>
        <ContractOnlyBadge
          label="Byte upload is simulated"
          detail={SIMULATED_UPLOAD_DETAIL}
        />
      </div>

      <p className="mb-4 text-sm text-text-secondary">
        Creating a draft calls the real{' '}
        <code className="text-text">POST /admin/media</code>. The byte upload to
        the presigned URL it returns is simulated by a mock adapter — no real
        bytes are ever sent to the backend or to object storage in this
        environment.
      </p>

      {draftMedia === null ? (
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="upload-file"
              className="text-sm font-medium text-text"
            >
              Video file (MP4)
            </label>
            <input
              id="upload-file"
              type="file"
              accept="video/mp4,.mp4"
              onChange={handleFileChange}
              disabled={isCreatingDraft}
              className="min-h-11 text-sm text-text file:mr-3 file:min-h-9 file:rounded-md file:border file:border-border file:bg-background file:px-4 file:py-2 file:text-sm file:font-medium file:text-text hover:file:bg-surface-muted"
            />
            <p className="text-xs text-text-muted">
              Choose an MP4 from your Photos/Gallery or Files.
            </p>
            {file ? (
              <p className="text-xs text-text-muted">
                {file.name} ({formatFileSize(file.size)})
              </p>
            ) : null}
            {fileError ? (
              <p role="alert" className="text-sm text-error">
                {fileError}
              </p>
            ) : null}
          </div>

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
                onChange={(event) =>
                  handleChange('seriesId', event.target.value)
                }
                disabled={isCreatingDraft}
                className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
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
                disabled={isCreatingDraft}
                className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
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
              disabled={isCreatingDraft}
              className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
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
                disabled={isCreatingDraft}
                className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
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
                onChange={(event) =>
                  handleChange('category', event.target.value)
                }
                disabled={isCreatingDraft}
                className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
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
              disabled={isCreatingDraft}
              className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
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
              disabled={isCreatingDraft}
              className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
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
              disabled={isCreatingDraft}
              className="h-4 w-4 rounded border-border"
            />
            Has embedded Indonesian subtitle
          </label>

          {metadataError ? (
            <p role="alert" className="text-sm text-error">
              {metadataError}
            </p>
          ) : null}
          {draftError ? (
            <p role="alert" className="text-sm text-error">
              {draftError}
            </p>
          ) : null}

          <FormActionBar>
            {canUpload ? (
              <Button
                type="submit"
                variant="primary"
                disabled={isCreatingDraft}
              >
                {isCreatingDraft
                  ? 'Creating draft…'
                  : 'Create draft & start upload'}
              </Button>
            ) : null}
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          </FormActionBar>
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-text-muted">Draft media ID</dt>
              <dd className="break-all text-text">{draftMedia.id}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Lifecycle state</dt>
              <dd className="text-text">{draftMedia.lifecycleState}</dd>
            </div>
          </dl>

          {phase === 'uploading' ? (
            <div className="flex flex-col gap-2">
              <div
                role="progressbar"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Simulated upload progress"
                className="h-2 w-full overflow-hidden rounded-full bg-background"
              >
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="text-sm text-text-secondary">
                Uploading (simulated)… {progress}%
              </p>
            </div>
          ) : null}

          {phase === 'succeeded' ? (
            <p role="status" className="text-sm text-text">
              {successMessage(draftMedia)}
            </p>
          ) : null}

          {phase === 'cancelled' ? (
            <p role="status" className="text-sm text-warning">
              Upload cancelled — no bytes were transferred. The draft record
              above still exists but has no simulated upload recorded against
              it.
            </p>
          ) : null}

          {phase === 'failed' ? (
            <p role="alert" className="text-sm text-error">
              Simulated upload failed — no bytes were transferred.
            </p>
          ) : null}

          {/* Every phase-specific action (Cancel upload / Retry upload) plus
              the always-available Close share one action row — a single
              `FormActionBar` (11C-R3), rather than a separate button
              embedded in each phase's own block, so exactly one sticky
              bottom bar appears on phone widths instead of several stacked
              ones. */}
          <FormActionBar>
            {phase === 'uploading' ? (
              <Button
                type="button"
                variant="secondary"
                onClick={handleCancelUpload}
              >
                Cancel upload
              </Button>
            ) : null}

            {phase === 'cancelled' || phase === 'failed' ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => void handleRetry()}
              >
                Retry upload
              </Button>
            ) : null}

            <Button type="button" variant="secondary" onClick={onClose}>
              Close
            </Button>
          </FormActionBar>
        </div>
      )}
    </div>
  );
}
