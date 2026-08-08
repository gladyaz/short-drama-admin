import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  ApiError,
  completeMediaUpload,
  createMediaUpload,
  publishMedia,
  type AdminMediaDto,
  type CreateMediaUploadInput,
  type PresignedUploadDto,
} from '../../lib/api';
import { ADMIN_ROLE, can } from '../../lib/auth/capabilities';
import {
  formatFileSize,
  validateUploadFile,
} from '../../lib/media/file-validation';
import {
  MockUploadFailedError,
  UploadCancelledError,
  type UploadAdapter,
} from '../../lib/upload/upload-adapter';
import {
  UPLOAD_CONTENT_TYPE,
  UploadFailedError,
  UploadNetworkError,
  UploadTimeoutError,
  XhrUploadAdapter,
} from '../../lib/upload/xhr-upload-adapter';
import { Button } from '../ui/Button';
import { FormActionBar } from '../ui/FormActionBar';
import { LifecycleBadge } from './LifecycleBadge';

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

const SELECT_FILE_MESSAGE = 'Select an MP4 file to upload.';

const STILL_RECOVERABLE_SUFFIX =
  ' The draft record above still exists and can be retried.';

/**
 * Builds the real `POST /admin/media` request body from the current form
 * values and the selected file — a pure function so it builds the exact same
 * shape from a single source of truth wherever it's called from.
 */
function buildCreateUploadInput(
  values: EpisodeUploadFormValues,
  file: File,
): CreateMediaUploadInput {
  return {
    seriesId: values.seriesId.trim(),
    title: values.title.trim(),
    episodeNumber: Number(values.episodeNumber),
    channelName: values.channelName.trim(),
    caption: values.caption.trim(),
    category: values.category.trim(),
    sourceLanguage: values.sourceLanguage.trim(),
    hasEmbeddedIndonesianSubtitle: values.hasEmbeddedIndonesianSubtitle,
    sizeBytes: file.size,
    contentType: UPLOAD_CONTENT_TYPE,
  };
}

/**
 * Human-readable message for a failed byte transfer (`XhrUploadAdapter` or
 * `MockUploadAdapter`, whichever is injected). Never resolves on failure, so
 * this is only ever reached for a genuine rejection — never a fabricated
 * success.
 */
function describeUploadFailure(error: unknown): string {
  if (
    error instanceof UploadNetworkError ||
    error instanceof UploadFailedError ||
    error instanceof UploadTimeoutError ||
    error instanceof MockUploadFailedError
  ) {
    return error.message;
  }
  return 'Upload failed. No bytes were confirmed transferred.';
}

/**
 * Human-readable message for a `complete-upload` rejection, mapping the
 * three backend verification failures (work unit 11L-B3) by `ApiError.code`
 * — the same pattern `EpisodeMetadataForm` already uses for
 * `DUPLICATE_EPISODE_NUMBER`. On any of the three the record stays `draft`
 * and the same `complete-upload` call is retryable once the upload is fixed,
 * so every message below ends by pointing the operator at retrying the
 * upload.
 */
function describeCompletionFailure(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'MEDIA_FILE_NOT_FOUND':
        return 'No file was found at the upload location — the upload may not have finished successfully. Retry the upload.';
      case 'UPLOAD_SIZE_MISMATCH':
        return 'The uploaded file size does not match what was declared when the upload started. Retry the upload with the original file.';
      case 'UPLOAD_CONTENT_TYPE_MISMATCH':
        return "The uploaded file's content type does not match the required video/mp4. Retry the upload.";
      default:
        return error.message;
    }
  }
  return 'Could not verify the upload. Retry the upload.';
}

/**
 * The lifecycle an operator watches this form drive, end to end:
 * `draft` (record created) -> `uploading` (real bytes, browser -> R2) ->
 * `verifying` (server-side HEAD check) -> `ready` (verified, Publish
 * unlocks) -> `publishing` -> `published`. Any step can fail without
 * fabricating a later one — `upload-failed`/`verification-failed`/
 * `publish-failed` are all recoverable, retryable dead ends, never silently
 * treated as success.
 *
 * `upload-link-expired` is the one EXCEPTION to "recoverable": once the
 * presigned URL from the current draft has expired, there is no in-app way
 * to resume it (see `handleRetryUpload`'s doc), so it is a deliberate
 * TERMINAL dead end, distinct from the retryable ones above.
 */
type UploadPhase =
  | 'idle'
  | 'creating-draft'
  | 'uploading'
  | 'upload-cancelled'
  | 'upload-failed'
  | 'upload-link-expired'
  | 'verifying'
  | 'verification-failed'
  | 'ready'
  | 'publishing'
  | 'publish-failed'
  | 'published';

/** Phases from which "Retry upload" (re-transfer the bytes, then re-verify) is offered. Deliberately excludes `upload-link-expired` — see that phase's doc. */
const RETRYABLE_UPLOAD_PHASES: ReadonlySet<UploadPhase> = new Set<UploadPhase>([
  'upload-cancelled',
  'upload-failed',
  'verification-failed',
]);

interface EpisodeUploadFormProps {
  onClose: () => void;
  /**
   * Injectable for tests. Defaults to the real {@link XhrUploadAdapter}
   * (Slice 11L) — bytes PUT directly from the browser to the presigned R2
   * URL. Tests inject a `MockUploadAdapter` for fast, deterministic
   * progress/cancel/retry behavior without real network timing.
   */
  uploadAdapter?: UploadAdapter;
  /**
   * The current session's `GET /admin/whoami` role (11C-R5), used to gate the
   * "Create draft & start upload" submit and the Publish action behind
   * `can(..., role)`. Optional and defaults to `"admin"` so every existing
   * render of this form (which never passed a role before this slice) keeps
   * every action visible, unchanged. The real caller (`MediaPage`) always
   * passes the real `useAuth().role` — omitting it is a test-only
   * convenience.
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
 * New-episode upload form — REAL end to end as of Slice 11L (work units
 * 11L-A1/11L-A2). Every backend call this form makes is real and
 * admin-guarded:
 *
 *   1. `POST /admin/media` (draft-create) — creates a genuine `draft` row
 *      and a genuine presigned PUT URL, now also declaring `sizeBytes`/
 *      `contentType` so the backend has something to verify against later.
 *   2. The byte transfer itself — a real `PUT` straight from the browser to
 *      the presigned URL (`XhrUploadAdapter`, browser -> R2 directly, never
 *      through this backend) by default; a `MockUploadAdapter` remains
 *      injectable for deterministic tests.
 *   3. `POST /admin/media/:id/complete-upload` — real server-side
 *      verification (`HeadObject` against the declared size/content-type);
 *      only on success does the record become `ready`.
 *   4. `POST /admin/media/:id/publish` — unlocked only once the record is
 *      `ready`.
 *
 * No step here ever fabricates success: a failed upload or a failed
 * verification leaves the draft record visibly recoverable with a retry
 * action, and Publish stays disabled until the backend itself reports
 * `ready`.
 */
export function EpisodeUploadForm({
  onClose,
  uploadAdapter,
  role = ADMIN_ROLE,
}: EpisodeUploadFormProps) {
  const adapterRef = useRef<UploadAdapter>(
    uploadAdapter ?? new XhrUploadAdapter(),
  );
  const canUpload = can('media:upload', role);
  const canPublish = can('media:publish', role);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [values, setValues] = useState<EpisodeUploadFormValues>(EMPTY_VALUES);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const [phase, setPhase] = useState<UploadPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [draftMedia, setDraftMedia] = useState<AdminMediaDto | null>(null);
  const [presignedUpload, setPresignedUpload] =
    useState<PresignedUploadDto | null>(null);

  // LOW-5 fix: if the operator navigates away / this form unmounts while a
  // byte transfer is still in flight, abort it. Without this, the PUT (and
  // the `complete-upload` verification `runUpload` chains into afterward)
  // would keep running invisibly and could advance the draft to `ready`
  // well after the operator believed they'd abandoned it. This only guards
  // the (typically much longer) byte-transfer phase — see `handleClose`'s
  // comment for the narrower residual gap during the brief network round
  // trips of the other phases.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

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

  /** Verifies the upload via the real `complete-upload` and, on success, advances the record to `ready`. */
  async function verifyUpload(mediaId: string): Promise<void> {
    setPhase('verifying');
    try {
      const updated = await completeMediaUpload(mediaId);
      setDraftMedia(updated);
      setPhase('ready');
    } catch (error) {
      setPhase('verification-failed');
      setActionError(describeCompletionFailure(error));
    }
  }

  /** Runs the real (or injected mock) byte transfer, then chains into verification on success. Never marks success on a failed transfer. */
  async function runUpload(
    url: string,
    uploadFile: File,
    mediaId: string,
  ): Promise<void> {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setPhase('uploading');
    setProgress(0);
    setActionError(null);

    let uploadError: unknown = null;
    try {
      await adapterRef.current.upload({
        url,
        file: uploadFile,
        signal: controller.signal,
        onProgress: (event) => setProgress(event.percent),
      });
    } catch (error) {
      uploadError = error;
    } finally {
      abortControllerRef.current = null;
    }

    if (uploadError) {
      if (uploadError instanceof UploadCancelledError) {
        setPhase('upload-cancelled');
      } else {
        setPhase('upload-failed');
        setActionError(describeUploadFailure(uploadError));
      }
      return;
    }

    await verifyUpload(mediaId);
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
      const response = await createMediaUpload(
        buildCreateUploadInput(values, file),
      );
      setDraftMedia(response.media);
      setPresignedUpload(response.upload);
      await runUpload(response.upload.url, file, response.media.id);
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

  /**
   * LOW-5 fix: Close/Cancel must abort an in-flight byte transfer first, not
   * just hide the form. Without this, clicking Close mid-upload left the PUT
   * (and the `verifyUpload` it chains into on success) running invisibly,
   * able to silently advance the draft `draft -> ready` after the operator
   * believed they'd abandoned it.
   *
   * Residual, narrower gap (unchanged by this fix, and out of scope for a
   * LOW-severity item): `apiFetch` has no request-cancellation support, so
   * if Close lands exactly during the brief `creating-draft`/`verifying`/
   * `publishing` network round trip — not the byte transfer itself — that
   * single in-flight backend call still completes. Only the byte transfer
   * (by far the longest-running step) is guarded here.
   */
  function handleClose(): void {
    abortControllerRef.current?.abort();
    onClose();
  }

  /**
   * Retry-design decision (work unit 11L-A2, revised after review — see
   * `upload-link-expired`'s doc on {@link UploadPhase}): if the presigned URL
   * from the original initiate has not yet expired, retry re-PUTs the SAME
   * file to that SAME URL — no new backend call needed beyond the eventual
   * re-verification. That in-window path is the only retry this form offers.
   *
   * If the URL HAS expired, this deliberately does NOT auto-reinitiate a
   * fresh draft. An earlier version of this form did — but `POST
   * /admin/media` always mints a NEW draft row (there is no route to reissue
   * a presigned URL for the EXISTING one), and reinitiating sends the SAME
   * `(seriesId, episodeNumber)` as the original, still-existing draft. The
   * backend's duplicate-episode check rejects that unconditionally with
   * `409 DUPLICATE_EPISODE_NUMBER`, so the "retry" could never actually
   * succeed — it would just loop on an identical failure while telling the
   * operator the draft "can be retried", which is false. Instead this moves
   * to the terminal `upload-link-expired` phase, which names the existing
   * draft id and tells the operator what to actually do about it (see the
   * rendered copy below). A proper fix needs a backend endpoint to reissue
   * an upload URL for an existing draft id — that is out of this slice's
   * approved scope (Slice 11L reuses only the existing
   * `POST /admin/media`/`.../complete-upload` routes).
   */
  async function handleRetryUpload(): Promise<void> {
    if (!draftMedia || !file) {
      return;
    }
    const presignedUrlStillValid =
      presignedUpload !== null &&
      new Date(presignedUpload.expiresAt).getTime() > Date.now();

    if (presignedUrlStillValid && presignedUpload) {
      await runUpload(presignedUpload.url, file, draftMedia.id);
      return;
    }

    setPhase('upload-link-expired');
    setActionError(null);
  }

  async function handlePublish(): Promise<void> {
    if (!draftMedia) {
      return;
    }
    setPhase('publishing');
    setActionError(null);
    try {
      const updated = await publishMedia(draftMedia.id);
      setDraftMedia(updated);
      setPhase('published');
    } catch (error) {
      setPhase('publish-failed');
      setActionError(
        error instanceof ApiError
          ? error.message
          : 'Could not publish. Try again.',
      );
    }
  }

  const isCreatingDraft = phase === 'creating-draft';
  const isUploading = phase === 'uploading';
  const isVerifying = phase === 'verifying';
  const isPublishing = phase === 'publishing';
  const canRetryUpload = RETRYABLE_UPLOAD_PHASES.has(phase);
  const isReady = draftMedia?.lifecycleState === 'ready';
  const isPublished = draftMedia?.lifecycleState === 'published';

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-text">New episode</h2>
      </div>

      <p className="mb-4 text-sm text-text-secondary">
        Creating a draft calls the real{' '}
        <code className="text-text">POST /admin/media</code>. The selected file
        is then uploaded directly from your browser to object storage and
        verified server-side (<code className="text-text">complete-upload</code>
        ) before the episode becomes Ready to publish.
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
            <Button type="button" variant="secondary" onClick={handleClose}>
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
              <dd>
                <LifecycleBadge state={draftMedia.lifecycleState} />
              </dd>
            </div>
          </dl>

          {isUploading ? (
            <div className="flex flex-col gap-2">
              <div
                role="progressbar"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Upload progress"
                className="h-2 w-full overflow-hidden rounded-full bg-background"
              >
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="text-sm text-text-secondary">
                Uploading… {progress}%
              </p>
            </div>
          ) : null}

          {isVerifying ? (
            <p role="status" className="text-sm text-text-secondary">
              Verifying the upload…
            </p>
          ) : null}

          {phase === 'upload-cancelled' ? (
            <p role="status" className="text-sm text-warning">
              Upload cancelled — no bytes were confirmed transferred.
              {STILL_RECOVERABLE_SUFFIX}
            </p>
          ) : null}

          {phase === 'upload-failed' ? (
            <p role="alert" className="text-sm text-error">
              {actionError}
              {STILL_RECOVERABLE_SUFFIX}
            </p>
          ) : null}

          {phase === 'verification-failed' ? (
            <p role="alert" className="text-sm text-error">
              {actionError}
              {STILL_RECOVERABLE_SUFFIX}
            </p>
          ) : null}

          {phase === 'upload-link-expired' ? (
            <p role="alert" className="text-sm text-error">
              The upload link for draft {draftMedia.id} has expired, and this
              dashboard has no way to reissue an upload link for an existing
              draft — retrying here cannot succeed. This draft is not lost: it
              still exists in the inventory list (lifecycle state{' '}
              {draftMedia.lifecycleState}). To finish this episode, either
              remove this draft or change its episode number (via the inventory
              list or &ldquo;Manage media by ID&rdquo;), then start a brand new
              upload for the file.
            </p>
          ) : null}

          {phase === 'ready' ? (
            <p role="status" className="text-sm text-text">
              Upload verified — this episode is now Ready. Publish when
              you&rsquo;re ready to make it live.
            </p>
          ) : null}

          {phase === 'publish-failed' ? (
            <p role="alert" className="text-sm text-error">
              {actionError}
            </p>
          ) : null}

          {phase === 'published' ? (
            <p role="status" className="text-sm text-text">
              Published — this episode is now live.
            </p>
          ) : null}

          {/* Every phase-specific action (Cancel upload / Retry upload /
              Publish) plus the always-available Close share one action row —
              a single `FormActionBar` (11C-R3), rather than a separate
              button embedded in each phase's own block, so exactly one
              sticky bottom bar appears on phone widths instead of several
              stacked ones. */}
          <FormActionBar>
            {isUploading ? (
              <Button
                type="button"
                variant="secondary"
                onClick={handleCancelUpload}
              >
                Cancel upload
              </Button>
            ) : null}

            {canRetryUpload ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => void handleRetryUpload()}
              >
                Retry upload
              </Button>
            ) : null}

            {canPublish && !isPublished ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => void handlePublish()}
                disabled={!isReady || isPublishing}
              >
                {isPublishing ? 'Publishing…' : 'Publish'}
              </Button>
            ) : null}

            <Button type="button" variant="secondary" onClick={handleClose}>
              Close
            </Button>
          </FormActionBar>
        </div>
      )}
    </div>
  );
}
