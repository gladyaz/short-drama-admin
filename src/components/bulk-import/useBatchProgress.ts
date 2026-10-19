import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../lib/api/errors';
import {
  fetchImportBatchProgress,
  type ImportBatchProgressDto,
} from '../../lib/api/import-batches';
import {
  issueFromApiError,
  type UploadIssue,
} from '../../lib/bulk-import/upload-errors';

/** While uploads run or videos process. */
export const ACTIVE_POLL_MS = 4000;
/** Nothing in flight locally; the worker may still be processing. */
export const IDLE_POLL_MS = 15000;
/** Failed polls back off exponentially up to this. */
export const MAX_POLL_BACKOFF_MS = 60000;

export interface BatchProgressOptions {
  /** Uploads are running in this browser. */
  active: boolean;
  /**
   * Before the first successful read only: whether rows are believed to be
   * processing. Afterwards the server summary itself decides.
   */
  activeUntilFirstRead?: boolean;
  activeIntervalMs?: number;
  idleIntervalMs?: number;
  fetchProgress?: typeof fetchImportBatchProgress;
}

export interface UseBatchProgress {
  progress: ImportBatchProgressDto | null;
  error: UploadIssue | null;
  /** Poll now (e.g. after uploads start, finish or a retry). */
  refresh: () => void;
}

/**
 * Polls `GET /admin/import-batches/:id/progress` — the derived, one-query
 * batch summary — every few seconds while anything is active, slowly when
 * idle, and not at all once ingestion is complete with nothing active.
 * Polling pauses while the tab is hidden and resumes when it is shown.
 * Row-level state is NOT polled here (see the targeted items refresh).
 */
export function useBatchProgress(
  batchId: string,
  options: BatchProgressOptions,
): UseBatchProgress {
  const [progress, setProgress] = useState<ImportBatchProgressDto | null>(null);
  const [error, setError] = useState<UploadIssue | null>(null);
  const [nonce, setNonce] = useState(0);
  const optionsRef = useRef(options);
  const latestRef = useRef<ImportBatchProgressDto | null>(null);
  useEffect(() => {
    optionsRef.current = options;
  });

  const refresh = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let failures = 0;
    let stopped = false;

    const isActive = () => {
      const latest = latestRef.current;
      const serverActive = latest
        ? latest.summary.processing > 0
        : (optionsRef.current.activeUntilFirstRead ?? false);
      return optionsRef.current.active || serverActive;
    };
    const isTerminal = () =>
      latestRef.current?.ingestionComplete === true && !isActive();

    const schedule = () => {
      if (controller.signal.aborted || stopped || isTerminal()) return;
      const { activeIntervalMs, idleIntervalMs } = optionsRef.current;
      const base = isActive()
        ? (activeIntervalMs ?? ACTIVE_POLL_MS)
        : (idleIntervalMs ?? IDLE_POLL_MS);
      const delay = Math.min(base * 2 ** failures, MAX_POLL_BACKOFF_MS);
      timer = setTimeout(() => void tick(), delay);
    };

    const tick = async () => {
      timer = null;
      if (inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      const fetchProgress =
        optionsRef.current.fetchProgress ?? fetchImportBatchProgress;
      try {
        const next = await fetchProgress(batchId, {
          signal: controller.signal,
        });
        latestRef.current = next;
        failures = 0;
        setProgress(next);
        setError(null);
      } catch (caught) {
        if (controller.signal.aborted) return;
        failures += 1;
        // Signed out: the app's session handling takes over; stop polling.
        if (caught instanceof ApiError && caught.status === 401) stopped = true;
        setError(issueFromApiError(caught));
      } finally {
        inFlight = false;
      }
      schedule();
    };

    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        timer === null &&
        !stopped &&
        !isTerminal()
      ) {
        void tick();
      }
    };

    void tick();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [batchId, nonce]);

  return { progress, error, refresh };
}
