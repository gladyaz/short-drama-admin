import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { ImportBatchProgressDto } from '../../lib/api/import-batches';
import { MAX_IMPORT_ITEMS_PAGE_SIZE } from '../../lib/bulk-import/contract';
import { MAX_WINDOW_PAGES } from '../../lib/bulk-import/upload-loader';
import type {
  UploadCounts,
  UploadRowView,
} from '../../lib/bulk-import/upload-rows';
import type {
  SessionPhase,
  SessionSnapshot,
} from '../../lib/bulk-import/upload-session-types';
import type { Stat } from './StatCards';
import type { UploadPlanSummary } from './UploadStartPanel';
import type { UploadBatchData } from './useUploadBatchData';

/**
 * The upload step's pure helpers (retry partitioning, plan and stat
 * summaries, announcements) and its two small refresh/focus hooks, kept
 * apart so `UploadStep` reads as layout and wiring.
 */

/** Widest rowRef span a targeted window refresh re-reads. */
const MAX_WINDOW_ROWS = MAX_WINDOW_PAGES * MAX_IMPORT_ITEMS_PAGE_SIZE;
/** How long after an action focus may be restored to the controls. */
const FOCUS_RESTORE_WINDOW_MS = 2000;

interface ServerRowRefreshParams {
  progress: ImportBatchProgressDto | null;
  phase: SessionPhase;
  visibleRange: RefObject<[number, number] | null>;
  refreshWindow: (fromRowRef: number, toRowRef: number) => void;
  reloadAll: () => void;
}

/**
 * Keeps row states honest without polling every row:
 * - when the batch summary moves, re-read the rows on screen (only if they
 *   span at most a few item pages — a sparse filtered view is not re-read
 *   piecemeal);
 * - once processing has drained with no upload run in progress (idle or
 *   finished — a pause is not a settle), or the import is complete, reload
 *   the whole batch ONCE so off-screen rows, filters and counts are
 *   accurate again.
 */
export function useServerRowRefresh({
  progress,
  phase,
  visibleRange,
  refreshWindow,
  reloadAll,
}: ServerRowRefreshParams): void {
  const signature = progress
    ? [
        progress.summary.processing,
        progress.summary.ready,
        progress.summary.failed,
        phase,
      ].join(':')
    : null;
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (signature === null || signature === previous.current) return;
    const isFirst = previous.current === null;
    previous.current = signature;
    const range = visibleRange.current;
    if (isFirst || !range || range[1] - range[0] >= MAX_WINDOW_ROWS) return;
    refreshWindow(range[0], range[1]);
  }, [signature, visibleRange, refreshWindow]);

  const settled = progress
    ? (phase === 'idle' || phase === 'finished') &&
      (progress.ingestionComplete || progress.summary.processing === 0)
    : null;
  const wasSettled = useRef<boolean | null>(null);
  useEffect(() => {
    if (settled === null) return;
    const before = wasSettled.current;
    wasSettled.current = settled;
    if (before === false && settled) reloadAll();
  }, [settled, reloadAll]);
}

type FocusTarget = RefObject<HTMLElement | null>;

/**
 * After Start / Pause / Resume / Retry the clicked control often disappears
 * (the panel or row changes). If focus fell back to <body>, move it to the
 * requested target — the upload controls by default, the table for row
 * actions — without scrolling, so keyboard and screen-reader users keep
 * their place.
 */
export function useFocusRestore(
  controlsRef: FocusTarget,
  snapshot: SessionSnapshot | null,
): (target?: FocusTarget) => void {
  const restoreUntil = useRef(0);
  const targetRef = useRef<FocusTarget | null>(null);
  useEffect(() => {
    if (Date.now() > restoreUntil.current) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const element = (targetRef.current ?? controlsRef).current;
    if (element) {
      element.focus({ preventScroll: true });
      restoreUntil.current = 0;
    }
  }, [snapshot, controlsRef]);
  return useCallback((target?: FocusTarget) => {
    targetRef.current = target ?? null;
    restoreUntil.current = Date.now() + FOCUS_RESTORE_WINDOW_MS;
  }, []);
}

export function partitionRetry(
  rows: readonly UploadRowView[],
  rowRefs: readonly number[],
): { viaRetry: number[]; viaStart: number[] } {
  const byRef = new Map(rows.map((row) => [row.rowRef, row]));
  const viaRetry: number[] = [];
  const viaStart: number[] = [];
  for (const rowRef of rowRefs) {
    const row = byRef.get(rowRef);
    if (!row?.retryable) continue;
    if (row.local?.status === 'error' || row.server === 'failed') {
      viaRetry.push(rowRef);
    } else if (row.category === 'needs_upload' && row.hasFile) {
      viaStart.push(rowRef);
    }
  }
  return { viaRetry, viaStart };
}

const HANDED_OFF = new Set(['processing', 'ready', 'failed']);

export function planSummary(
  rows: readonly UploadRowView[],
  warnings: number,
): UploadPlanSummary {
  let toUpload = 0;
  let withFile = 0;
  let skipped = 0;
  let alreadyUploaded = 0;
  for (const row of rows) {
    if (row.category === 'needs_upload') {
      toUpload += 1;
      if (row.hasFile) withFile += 1;
    } else if (row.category === 'skipped') {
      skipped += 1;
    } else if (HANDED_OFF.has(row.server)) {
      alreadyUploaded += 1;
    }
  }
  return {
    totalEpisodes: rows.length,
    toUpload,
    withFile,
    missingFile: toUpload - withFile,
    skipped,
    alreadyUploaded,
    warnings,
  };
}

export function batchStats(
  progress: ImportBatchProgressDto | null,
  counts: UploadCounts,
  data: UploadBatchData,
): Stat[] {
  const summary = progress?.summary;
  return [
    {
      label: 'Total episodes',
      value: summary?.totalEpisodes ?? data.rows.size,
    },
    {
      label: 'Skipped existing',
      value: summary?.skippedExists ?? counts.skipped,
    },
    { label: 'Not prepared', value: summary?.notPrepared ?? 0 },
    { label: 'Awaiting upload', value: summary?.awaitingUpload ?? 0 },
    { label: 'Uploading now', value: counts.uploading },
    {
      label: 'Processing',
      value: summary?.processing ?? counts.processing,
      tone: 'warning',
    },
    { label: 'Ready', value: summary?.ready ?? counts.ready, tone: 'success' },
    { label: 'Failed', value: summary?.failed ?? counts.failed, tone: 'error' },
  ];
}

/** One message per state change — never per chunk or per percent. */
export function announcement(
  phase: SessionPhase,
  complete: boolean,
  counts: UploadCounts,
): string {
  if (complete) return 'Bulk import complete.';
  if (phase === 'running') return 'Uploading videos…';
  if (phase === 'paused') return 'Uploads paused.';
  if (phase === 'finished') {
    return counts.failed > 0
      ? 'Uploads stopped. Some episodes need attention.'
      : 'Uploads finished. Videos are processing on the server.';
  }
  return '';
}
