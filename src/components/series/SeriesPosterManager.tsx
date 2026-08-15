import { useEffect, useRef, useState } from 'react';
import {
  completeSeriesCoverUpload,
  createSeriesCoverUpload,
  updateSeries,
  type SeriesWithCoverDto,
} from '../../lib/api';
import {
  posterErrorMessage,
  type PosterFlowStage,
} from '../../lib/series/poster-error-message';
import {
  POSTER_ACCEPT_ATTRIBUTE,
  validatePosterFile,
} from '../../lib/series/poster-file-validation';
import type { UploadAdapter } from '../../lib/upload/upload-adapter';
import { XhrUploadAdapter } from '../../lib/upload/xhr-upload-adapter';
import { Button } from '../ui/Button';
import { SeriesPosterFrame } from './SeriesPosterFrame';

/**
 * Manage a series' poster against the real backend contract (backend commit
 * `3190d93`): presign-init -> direct-to-R2 PUT -> verified complete.
 *
 * SAVED vs PENDING. The single most important property of this component is
 * that the SAVED poster (`series.coverUrl`, minted by the backend) stays the
 * authoritative state until a replacement is fully verified. A locally
 * selected file is shown as an explicitly-labelled PENDING preview and is
 * never mistaken for saved state; if any step fails, the saved poster is what
 * remains saved, and the status copy says so.
 *
 * CONCURRENCY POLICY (Option A). A second upload can never start while one is
 * in flight — the file input, the action button, and Remove are all disabled
 * for the duration, so the client is single-flight by construction rather than
 * by racing cancellation logic. Cancel is the deliberate exception: it stays
 * live during the byte transfer and genuinely aborts it, because a button
 * labelled "Cancel" that cannot cancel is worse than no button.
 *
 * That does NOT make the backend's currency check redundant, and this
 * component still handles `409 SERIES_COVER_KEY_SUPERSEDED` explicitly: a
 * second browser tab, a reopened panel, or a retried request can still present
 * a key that a newer presign has superseded. On that error the stale key is
 * discarded — never replayed — and the saved poster stays authoritative.
 *
 * The panel is keyed by series id at the `SeriesForm` call site. That is load
 * bearing: without it, retargeting Edit at another series would keep a staged
 * file and upload it onto the wrong record.
 */

/** The upload lifecycle, mirrored into user-visible status text. */
type PosterPhase =
  | 'idle'
  | 'selected'
  | 'preparing'
  | 'uploading'
  | 'saving'
  | 'removing'
  | 'saved';

const BUSY_PHASES: readonly PosterPhase[] = [
  'preparing',
  'uploading',
  'saving',
  'removing',
];

/** What the parent form needs to know to avoid discarding work silently. */
export interface PosterActivity {
  /** A request is in flight; the form must not close or submit under it. */
  isBusy: boolean;
  /** A file is staged but not uploaded — closing the form would discard it. */
  hasPendingSelection: boolean;
}

interface SeriesPosterManagerProps {
  series: SeriesWithCoverDto;
  /**
   * Called with the authoritative series after any successful cover mutation,
   * so the parent can invalidate/refetch its own queries. The row passed here
   * always originates from the backend — never assembled client-side.
   */
  onCoverChanged: (series: SeriesWithCoverDto) => void;
  /**
   * Reports upload activity so the surrounding form can disable its own Save
   * while a request is in flight, and warn before discarding a staged
   * selection. Without this the form's Save would close the panel and drop a
   * pending poster with no trace.
   *
   * Deliberately takes PRIMITIVES rather than a `PosterActivity` object: this
   * fires from an effect that lists the callback in its deps, so a caller
   * passing an inline lambda plus a fresh object literal would never hit
   * React's `Object.is` bail-out and would loop until "Maximum update depth
   * exceeded". With primitives, a naive caller's `setState` simply bails.
   */
  onActivityChange?: (isBusy: boolean, hasPendingSelection: boolean) => void;
  /**
   * Injectable purely so tests can drive the byte transfer deterministically.
   * Production always uses the real {@link XhrUploadAdapter}.
   */
  uploadAdapter?: UploadAdapter;
}

export function SeriesPosterManager({
  series,
  onCoverChanged,
  onActivityChange,
  uploadAdapter,
}: SeriesPosterManagerProps) {
  const [phase, setPhase] = useState<PosterPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const confirmRemoveRef = useRef<HTMLButtonElement>(null);
  const removeTriggerRef = useRef<HTMLButtonElement>(null);

  const adapterRef = useRef<UploadAdapter | null>(null);
  if (adapterRef.current === null) {
    adapterRef.current = uploadAdapter ?? new XhrUploadAdapter();
  }

  /**
   * Aborts an in-flight byte transfer when the panel goes away, matching
   * `EpisodeUploadForm`'s precedent. Without this, closing the form mid-upload
   * would let the PUT finish and `complete` then PERSIST the cover — quietly
   * overriding an operator who explicitly abandoned the panel. `isMountedRef`
   * additionally stops the flow from continuing past a real abort.
   */
  const abortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  // Object-URL lifecycle. Keyed on the CURRENT preview URL, so replacing a
  // selection revokes the previous URL and unmounting revokes the last one.
  // Without this, every re-pick would leak a blob for the page's lifetime.
  useEffect(() => {
    if (previewUrl === null) {
      return;
    }
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const isBusy = BUSY_PHASES.includes(phase);
  const hasPendingSelection = pendingFile !== null;

  useEffect(() => {
    onActivityChange?.(isBusy, hasPendingSelection);
  }, [isBusy, hasPendingSelection, onActivityChange]);

  /**
   * Move focus with the two-step remove confirmation, so a keyboard user is
   * not dropped back to <body> and forced to tab in from the top of the form.
   *
   * BOTH directions must run from an effect, not from the click handler:
   * React flushes the state update after the handler returns, so at handler
   * time the button being focused has not mounted yet (and the one being left
   * has not unmounted), making a direct `.focus()` a silent no-op.
   * `hasConfirmedRef` keeps the initial render from stealing focus.
   */
  const hasOpenedConfirmRef = useRef(false);
  useEffect(() => {
    if (isConfirmingRemove) {
      hasOpenedConfirmRef.current = true;
      confirmRemoveRef.current?.focus();
    } else if (hasOpenedConfirmRef.current) {
      hasOpenedConfirmRef.current = false;
      removeTriggerRef.current?.focus();
    }
  }, [isConfirmingRemove]);

  const savedCoverUrl = series.coverUrl;
  const hasSavedCover = savedCoverUrl !== null;
  // The PENDING preview takes the frame while one exists, so the admin sees
  // what they picked; `statusText` always states which one is on screen.
  const displayedUrl = previewUrl ?? savedCoverUrl;

  function clearSelection(): void {
    setPendingFile(null);
    // The actual revocation happens in the effect cleanup above.
    setPreviewUrl(null);
    setProgress(0);
    if (fileInputRef.current) {
      // Reset the native input so re-picking the SAME file still fires
      // `change` (browsers suppress it when the value is unchanged).
      fileInputRef.current.value = '';
    }
  }

  function handleFileChange(file: File | null): void {
    setError(null);
    setIsConfirmingRemove(false);

    if (file === null) {
      clearSelection();
      setPhase('idle');
      return;
    }

    const validation = validatePosterFile(file);
    if (!validation.valid) {
      // Local rejection: no presign, no PUT, no PATCH. Any prior selection is
      // dropped too, so the panel can never show a preview that was rejected.
      clearSelection();
      setPhase('idle');
      setError(validation.reason ?? 'That image cannot be used.');
      return;
    }

    setPendingFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setProgress(0);
    setPhase('selected');
  }

  function fail(cause: unknown, stage: PosterFlowStage): void {
    // Back to 'selected' (not 'idle') so the admin can retry without
    // re-picking — the local preview and file are still held.
    setPhase('selected');
    setProgress(0);
    setError(posterErrorMessage(cause, stage));
  }

  function handleCancel(): void {
    // During the transfer this genuinely aborts the PUT; the rejection is
    // handled as a cancellation below, not as a failure.
    abortRef.current?.abort();
    clearSelection();
    setPhase('idle');
    setError(null);
  }

  async function handleUpload(): Promise<void> {
    if (pendingFile === null || isBusy) {
      return;
    }
    setError(null);

    // STEP 1 — presign-init. Declares the real MIME type and byte length; the
    // backend mints the key. Nothing is persisted on the series yet.
    setPhase('preparing');
    let uploadUrl: string;
    let uploadKey: string;
    try {
      const { upload } = await createSeriesCoverUpload(series.id, {
        contentType: pendingFile.type,
        sizeBytes: pendingFile.size,
      });
      uploadUrl = upload.url;
      uploadKey = upload.key;
    } catch (presignError) {
      if (isMountedRef.current) {
        fail(presignError, 'presign');
      }
      return;
    }
    if (!isMountedRef.current) {
      return;
    }

    // STEP 2 — byte transfer straight to storage. On ANY failure here we must
    // NOT call complete: there is no verified object to point the series at.
    setPhase('uploading');
    setProgress(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await adapterRef.current!.upload({
        url: uploadUrl,
        file: pendingFile,
        // Must match what the presigned URL was signed for, or storage
        // rejects the PUT outright.
        contentType: pendingFile.type,
        signal: controller.signal,
        onProgress: (event) => setProgress(event.percent),
      });
    } catch (transferError) {
      // Key on whether an abort was actually REQUESTED, not on the error type.
      // A cancel is not a failure to report (the operator asked for it, and
      // `handleCancel` already reset the panel); but an adapter that
      // mislabelled a genuine failure as a cancellation must still surface,
      // or the panel would wedge in `uploading` with every control disabled.
      if (isMountedRef.current && !controller.signal.aborted) {
        fail(transferError, 'transfer');
      }
      return;
    } finally {
      // Generation guard: only clear the controller if it is still OURS. A
      // late-settling adapter must not null out a newer upload's controller
      // and leave that one un-abortable.
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
    if (!isMountedRef.current || controller.signal.aborted) {
      // Bytes may well have landed, but the operator abandoned or cancelled:
      // completing here would persist a cover they walked away from.
      return;
    }

    // STEP 3 — complete. The ONLY call that saves the poster: the backend
    // HEADs the real object and re-verifies it before writing coverImageKey.
    setPhase('saving');
    try {
      const updated = await completeSeriesCoverUpload(series.id, {
        key: uploadKey,
      });
      if (!isMountedRef.current) {
        return;
      }
      // Success is claimed only here, never earlier.
      clearSelection();
      setPhase('saved');
      onCoverChanged(updated);
    } catch (completeError) {
      // Includes 409 SERIES_COVER_KEY_SUPERSEDED. The stale key is dropped
      // rather than replayed, and the saved poster remains authoritative.
      if (isMountedRef.current) {
        fail(completeError, 'complete');
      }
    }
  }

  async function handleRemove(): Promise<void> {
    if (isBusy) {
      return;
    }
    setError(null);
    // `isConfirmingRemove` deliberately stays TRUE for the duration: the
    // "Removing…" label lives inside that branch, and keeping it set also
    // means a FAILED removal is one click from retry rather than two.
    setPhase('removing');
    try {
      // An explicit null clears the cover. PATCH returns the plain SeriesDto
      // (no signed coverUrl), so `coverUrl` is narrowed to null here — which
      // is exactly what a cleared cover means — and the parent still
      // invalidates its queries to refetch a canonical read path.
      const updated = await updateSeries(series.id, { coverImageKey: null });
      if (!isMountedRef.current) {
        return;
      }
      clearSelection();
      setIsConfirmingRemove(false);
      setPhase('idle');
      onCoverChanged({ ...updated, coverUrl: null });
    } catch (removeError) {
      if (!isMountedRef.current) {
        return;
      }
      setPhase('idle');
      setError(posterErrorMessage(removeError, 'remove'));
    }
  }

  const statusText = buildStatusText(phase, hasSavedCover);
  const actionLabel = hasSavedCover ? 'Replace poster' : 'Upload poster';
  const isUploading = phase === 'uploading';

  return (
    <section
      aria-labelledby="series-poster-heading"
      className="flex flex-col gap-3 rounded-md border border-border bg-background p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3
          id="series-poster-heading"
          className="text-sm font-medium text-text"
        >
          Poster
        </h3>
        <p className="text-xs text-text-secondary">
          Poster changes are saved on their own, as soon as you upload or remove
          — the form's Save changes button does not include them.
        </p>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row">
        <SeriesPosterFrame
          imageUrl={displayedUrl}
          /* The pending preview must not be announced as the saved poster —
             a screen-reader user would otherwise have no way to tell the two
             apart from the image alone. */
          alt={
            previewUrl === null
              ? `Poster for ${series.title}`
              : `Selected new poster for ${series.title}, not saved yet`
          }
          size="panel"
        />

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {/* The saved-vs-pending distinction, in words. Never conveyed by the
              frame's appearance alone. Progress deliberately lives OUTSIDE
              this live region — announcing every percent tick would flood a
              screen reader; only discrete phase changes belong here. */}
          <p
            data-testid="poster-status"
            role="status"
            aria-live="polite"
            className="text-xs text-text-secondary"
          >
            {statusText}
          </p>

          {isUploading ? (
            <div
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Poster upload progress"
              className="flex items-center gap-2"
            >
              <span className="h-2 flex-1 overflow-hidden rounded-pill bg-surface-muted">
                <span
                  className="block h-full bg-primary transition-all"
                  style={{ width: `${progress}%` }}
                />
              </span>
              <span className="text-xs text-text-secondary">{progress}%</span>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="series-poster-file"
              className="text-xs font-medium text-text"
            >
              {hasSavedCover ? 'Choose a replacement image' : 'Choose an image'}
            </label>
            <input
              ref={fileInputRef}
              id="series-poster-file"
              type="file"
              accept={POSTER_ACCEPT_ATTRIBUTE}
              disabled={isBusy}
              aria-describedby="series-poster-hint"
              onChange={(event) =>
                handleFileChange(event.target.files?.[0] ?? null)
              }
              className="min-h-11 rounded-md border border-border bg-background text-sm text-text file:mr-3 file:min-h-9 file:rounded-md file:border file:border-border file:bg-background file:px-4 file:py-2 file:text-sm file:font-medium file:text-text hover:file:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p id="series-poster-hint" className="text-xs text-text-secondary">
              JPG, PNG, or WebP. 10 MB maximum.
            </p>
          </div>

          {error ? (
            <p role="alert" className="text-xs text-error">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {pendingFile ? (
              <>
                <Button
                  type="button"
                  onClick={() => void handleUpload()}
                  disabled={isBusy}
                >
                  {buildActionLabel(phase, actionLabel)}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleCancel}
                  /* Live during the transfer — this genuinely aborts the PUT.
                     Only the two short JSON steps, which cannot be safely
                     abandoned mid-flight, disable it. */
                  disabled={phase === 'preparing' || phase === 'saving'}
                >
                  {isUploading ? 'Cancel upload' : 'Cancel poster upload'}
                </Button>
              </>
            ) : null}

            {hasSavedCover && !pendingFile ? (
              isConfirmingRemove ? (
                <>
                  <Button
                    ref={confirmRemoveRef}
                    type="button"
                    variant="secondary"
                    onClick={() => void handleRemove()}
                    disabled={isBusy}
                  >
                    {phase === 'removing'
                      ? 'Removing…'
                      : 'Confirm remove poster'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setIsConfirmingRemove(false)}
                    disabled={isBusy}
                  >
                    Keep poster
                  </Button>
                </>
              ) : (
                <Button
                  ref={removeTriggerRef}
                  type="button"
                  variant="secondary"
                  onClick={() => setIsConfirmingRemove(true)}
                  disabled={isBusy}
                >
                  Remove poster
                </Button>
              )
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The action button names the phase it is in, matching the status line. */
function buildActionLabel(phase: PosterPhase, actionLabel: string): string {
  switch (phase) {
    case 'preparing':
      return 'Preparing…';
    case 'uploading':
      return 'Uploading…';
    case 'saving':
      return 'Saving…';
    default:
      return actionLabel;
  }
}

function buildStatusText(phase: PosterPhase, hasSavedCover: boolean): string {
  switch (phase) {
    case 'selected':
      return hasSavedCover
        ? 'Showing the new image you picked. The saved poster has not changed yet — choose Replace poster to replace it.'
        : 'Showing the image you picked. It is not saved yet — choose Upload poster to save it.';
    case 'preparing':
      return 'Preparing upload…';
    case 'uploading':
      return 'Uploading the image…';
    case 'saving':
      return 'Verifying and saving the poster…';
    case 'removing':
      return 'Removing the poster…';
    case 'saved':
      return 'Poster saved. Showing the saved poster.';
    case 'idle':
    default:
      return hasSavedCover
        ? 'Showing the saved poster.'
        : 'No poster saved for this series yet.';
  }
}
