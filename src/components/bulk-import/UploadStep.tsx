import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { computeReadyGate } from '../../lib/bulk-import/ready-gate';
import type { UploadIssue } from '../../lib/bulk-import/upload-errors';
import type {
  BatchForUpload,
  LoaderOptions,
} from '../../lib/bulk-import/upload-loader';
import {
  matchFilesForRows,
  type ServerEpisodeRow,
} from '../../lib/bulk-import/upload-plan';
import {
  buildUploadRows,
  countUploadRows,
} from '../../lib/bulk-import/upload-rows';
import type { SessionPhase } from '../../lib/bulk-import/upload-session-types';
import { Button } from '../ui/Button';
import { ActiveUploads } from './ActiveUploads';
import { FileReselect, type ReselectSummary } from './FileReselect';
import { StatCards } from './StatCards';
import { UploadStartPanel } from './UploadStartPanel';
import { UploadStatusBanner } from './UploadStatusBanner';
import { UploadTable } from './UploadTable';
import {
  announcement,
  batchStats,
  partitionRetry,
  planSummary,
  useFocusRestore,
  useServerRowRefresh,
} from './upload-step-helpers';
import {
  useBatchProgress,
  type BatchProgressOptions,
} from './useBatchProgress';
import { useUploadBatchData, type UploadBatchData } from './useUploadBatchData';
import {
  useUploadSession,
  type UploadSessionOverrides,
} from './useUploadSession';

export interface UploadStepOverrides {
  session?: UploadSessionOverrides;
  loader?: LoaderOptions;
  poll?: Pick<BatchProgressOptions, 'activeIntervalMs' | 'idleIntervalMs'>;
}

interface UploadStepProps {
  batchId: string;
  /** UI-1's freshly loaded batch, or null when reopened from the URL. */
  initial: BatchForUpload | null;
  /** UI-1's canonical rowRef → File matches (empty after a reload). */
  initialFiles: ReadonlyMap<number, File>;
  /**
   * Told whether an upload run is in progress — running or paused (the
   * wizard locks its manifest inputs so the run is never torn down).
   */
  onBusyChange?: (busy: boolean) => void;
  overrides?: UploadStepOverrides;
}

/**
 * Step 4: upload. Pre-start it is the Ready gate plus a confirmation
 * summary; once started it drives one `UploadSession` (rolling prepare →
 * direct R2 PUT → complete-upload), polls batch progress, and offers
 * pause/resume, retry and file re-selection. It never publishes anything
 * and never touches posters.
 */
export function UploadStep({
  batchId,
  initial,
  initialFiles,
  onBusyChange,
  overrides,
}: UploadStepProps) {
  const headingId = useId();
  const batchData = useUploadBatchData(batchId, initial, overrides?.loader);
  const { state } = batchData;
  const data = state.status === 'ready' ? state.data : null;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2
          id={headingId}
          tabIndex={-1}
          className="text-lg font-semibold text-text focus:outline-none"
        >
          4. Upload
        </h2>
        <p className="text-sm text-text-secondary">
          Batch <code className="text-xs text-text">{batchId}</code>
          {data?.batch.name ? ` · ${data.batch.name}` : ''}. Videos upload
          straight from this browser to storage; the server then processes them.
          Nothing is published.
        </p>
      </div>
      {state.status === 'loading' ? (
        <p role="status" className="text-sm text-text-secondary">
          Loading the batch from the server…
        </p>
      ) : null}
      {state.status === 'error' ? (
        <div role="alert" className="flex flex-col gap-2 text-sm text-error">
          <span>
            Could not load this batch: {state.issue.message}{' '}
            <code className="text-xs text-text-muted">{state.issue.code}</code>
          </span>
          <Button
            variant="secondary"
            className="self-start"
            onClick={batchData.reload}
          >
            Try again
          </Button>
        </div>
      ) : null}
      {data ? (
        <UploadWorkspace
          batchId={batchId}
          data={data}
          initialFiles={initialFiles}
          refreshWindow={batchData.refreshWindow}
          reloadAll={batchData.reload}
          reloadError={batchData.reloadError}
          onBusyChange={onBusyChange}
          overrides={overrides}
        />
      ) : null}
    </section>
  );
}

interface UploadWorkspaceProps {
  batchId: string;
  data: UploadBatchData;
  initialFiles: ReadonlyMap<number, File>;
  refreshWindow: (fromRowRef: number, toRowRef: number) => void;
  reloadAll: () => void;
  reloadError: UploadIssue | null;
  onBusyChange?: (busy: boolean) => void;
  overrides?: UploadStepOverrides;
}

function UploadWorkspace({
  batchId,
  data,
  initialFiles,
  refreshWindow,
  reloadAll,
  reloadError,
  onBusyChange,
  overrides,
}: UploadWorkspaceProps) {
  const [files, setFiles] = useState<ReadonlyMap<number, File>>(initialFiles);
  const [reselect, setReselect] = useState<ReselectSummary | null>(null);
  const [confirming, setConfirming] = useState(false);
  const controlsRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const visibleRange = useRef<[number, number] | null>(null);

  const { session, snapshot, online } = useUploadSession({
    batchId,
    fileFor: (rowRef) => files.get(rowRef),
    rowFor: (rowRef) => data.rows.get(rowRef),
    overrides: overrides?.session,
  });
  const phase: SessionPhase = snapshot?.phase ?? 'idle';
  const running = phase === 'running';
  const busy = running || phase === 'paused';
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const rows = useMemo(
    () => buildUploadRows(data.rows, snapshot, (rowRef) => files.has(rowRef)),
    [data.rows, snapshot, files],
  );
  const counts = useMemo(() => countUploadRows(rows), [rows]);
  const gate = useMemo(() => computeReadyGate(data), [data]);
  const plan = useMemo(
    () => planSummary(rows, gate.rowsWithWarnings),
    [rows, gate.rowsWithWarnings],
  );

  // Polling activity = uploads running here, or the SERVER summary still
  // reporting processing rows (local row states go stale off screen and
  // must never keep polling alive). Before the first read, local counts.
  const {
    progress,
    error: progressError,
    refresh,
  } = useBatchProgress(batchId, {
    active: running,
    activeUntilFirstRead: counts.processing > 0,
    ...overrides?.poll,
  });
  useServerRowRefresh({
    progress,
    phase,
    visibleRange,
    refreshWindow,
    reloadAll,
  });
  const requestFocusRestore = useFocusRestore(controlsRef, snapshot);

  const refreshAll = () => {
    reloadAll();
    refresh();
  };

  const startUpload = () => {
    session?.start(
      rows
        .filter((row) => row.category === 'needs_upload' && row.hasFile)
        .map((row) => row.rowRef),
    );
    // The confirmation stays until the session reports the run (no flash
    // of the pre-start panel); once started it is not rendered at all.
    refresh();
    requestFocusRestore();
  };

  const retryRows = useCallback(
    (rowRefs: number[], focusTarget?: RefObject<HTMLElement | null>) => {
      if (!session) return;
      const { viaRetry, viaStart } = partitionRetry(rows, rowRefs);
      if (viaRetry.length > 0) session.retry(viaRetry);
      // Plain uploads begin only through "Start upload" (after confirming).
      if (viaStart.length > 0 && phase !== 'idle') session.start(viaStart);
      refresh();
      requestFocusRestore(focusTarget);
    },
    [session, rows, phase, refresh, requestFocusRestore],
  );
  const retryTableRows = useCallback(
    (rowRefs: number[]) => retryRows(rowRefs, tableRef),
    [retryRows],
  );

  const retryFailed = () =>
    retryRows(
      rows
        .filter((row) => row.category === 'failed' && row.retryable)
        .map((row) => row.rowRef),
    );

  const handleReselect = (picked: File[]) => {
    const current = rows.flatMap((view): ServerEpisodeRow[] => {
      const row = data.rows.get(view.rowRef);
      return row ? [{ ...row, ingestionState: view.server }] : [];
    });
    const result = matchFilesForRows(current, picked);
    setFiles((previous) => new Map([...previous, ...result.files]));
    setReselect({
      matched: result.files.size,
      unresolved: result.unresolved.size,
    });
  };

  const onVisibleRange = useCallback((from: number, to: number) => {
    visibleRange.current = [from, to];
  }, []);

  const started = phase !== 'idle';
  const remaining = rows.filter(
    (row) => row.category === 'needs_upload' && row.hasFile && !row.local,
  ).length;

  return (
    <div className="flex flex-col gap-5">
      <div role="status" aria-live="polite" className="sr-only">
        {announcement(phase, progress?.ingestionComplete ?? false, counts)}
      </div>

      <UploadStatusBanner
        phase={phase}
        pauseReason={snapshot?.pauseReason ?? null}
        online={online}
        progress={progress}
        counts={counts}
        onRetryFailed={retryFailed}
      />

      <StatCards
        label="Batch progress"
        stats={batchStats(progress, counts, data)}
      />
      {progressError ? (
        <p role="status" className="text-xs text-warning">
          Status updates are delayed: {progressError.message}{' '}
          <code className="text-text-muted">{progressError.code}</code>
        </p>
      ) : null}
      {reloadError ? (
        <p role="status" className="text-xs text-warning">
          Could not refresh the rows: {reloadError.message}{' '}
          <code className="text-text-muted">{reloadError.code}</code>. The last
          known state is shown; use “Refresh status” to try again.
        </p>
      ) : null}

      {!started ? (
        <UploadStartPanel
          gate={gate}
          plan={plan}
          confirming={confirming}
          online={online}
          onContinue={() => setConfirming(true)}
          onCancel={() => setConfirming(false)}
          onStart={startUpload}
        />
      ) : (
        <div
          ref={controlsRef}
          tabIndex={-1}
          role="group"
          aria-label="Upload controls"
          className="flex flex-wrap gap-2 focus:outline-none"
        >
          {phase === 'running' ? (
            <Button
              variant="secondary"
              onClick={() => {
                session?.pause();
                requestFocusRestore();
              }}
            >
              Pause uploads
            </Button>
          ) : null}
          {phase === 'paused' ? (
            <Button
              onClick={() => {
                session?.resume();
                requestFocusRestore();
              }}
              disabled={!online}
            >
              Resume uploads
            </Button>
          ) : null}
          {phase === 'finished' && remaining > 0 ? (
            <Button onClick={startUpload}>
              Upload remaining ({remaining})
            </Button>
          ) : null}
          <Button variant="secondary" onClick={refreshAll}>
            Refresh status
          </Button>
        </div>
      )}

      {plan.missingFile > 0 || reselect !== null ? (
        <FileReselect
          missing={plan.missingFile}
          last={reselect}
          disabled={phase === 'running'}
          onFiles={handleReselect}
        />
      ) : null}

      {session && started ? (
        <ActiveUploads
          session={session}
          running={
            phase === 'running' || (snapshot?.activeRowRefs.length ?? 0) > 0
          }
          sessionBytes={snapshot?.sessionBytes ?? 0}
          rowFor={(rowRef) => data.rows.get(rowRef)}
        />
      ) : null}

      <div
        ref={tableRef}
        tabIndex={-1}
        role="region"
        aria-label="Upload rows"
        className="focus:outline-none"
      >
        <UploadTable
          rows={rows}
          counts={counts}
          onRetry={retryTableRows}
          onVisibleRange={onVisibleRange}
          canStartRows={started}
          disabled={!online || !gate.eligible}
        />
      </div>
    </div>
  );
}
