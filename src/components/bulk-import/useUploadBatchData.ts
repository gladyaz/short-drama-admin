import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ImportBatchDto,
  ImportEpisodeItemDto,
  ImportSeriesItemDto,
} from '../../lib/api/import-batches';
import {
  issueFromApiError,
  type UploadIssue,
} from '../../lib/bulk-import/upload-errors';
import {
  loadBatchForUpload,
  loadEpisodeWindow,
  type BatchForUpload,
  type LoaderOptions,
} from '../../lib/bulk-import/upload-loader';
import {
  toServerEpisodeRow,
  type ServerEpisodeRow,
} from '../../lib/bulk-import/upload-plan';

export interface UploadBatchData {
  batch: ImportBatchDto;
  seriesItems: readonly ImportSeriesItemDto[];
  episodeItems: readonly ImportEpisodeItemDto[];
  /** rowRef → the server's last-read row state. */
  rows: ReadonlyMap<number, ServerEpisodeRow>;
}

export type UploadBatchDataState =
  | { status: 'loading' }
  | { status: 'error'; issue: UploadIssue }
  | { status: 'ready'; data: UploadBatchData };

export interface UseUploadBatchData {
  state: UploadBatchDataState;
  /**
   * A re-read that failed AFTER the batch was loaded. The loaded rows (and
   * the running upload workspace) are kept; only this note is shown.
   */
  reloadError: UploadIssue | null;
  /** Re-read rows `from..to` (a few pages at most) and merge them in. */
  refreshWindow: (fromRowRef: number, toRowRef: number) => void;
  /** Re-read the whole batch (explicit operator action). */
  reload: () => void;
}

/** Per row, the newer of two reads wins (a slow read never rolls back). */
function mergeRows(
  current: ReadonlyMap<number, ServerEpisodeRow>,
  items: readonly ImportEpisodeItemDto[],
  readAt: number,
): Map<number, ServerEpisodeRow> {
  const rows = new Map(current);
  for (const item of items) {
    if ((rows.get(item.rowRef)?.readAt ?? 0) > readAt) continue;
    rows.set(item.rowRef, toServerEpisodeRow(item, readAt));
  }
  return rows;
}

function toData(source: BatchForUpload, readAt: number): UploadBatchData {
  return {
    batch: source.batch,
    seriesItems: source.seriesItems,
    episodeItems: source.episodeItems,
    rows: new Map(
      source.episodeItems.map((item) => [
        item.rowRef,
        toServerEpisodeRow(item, readAt),
      ]),
    ),
  };
}

/**
 * The server rows of the batch being uploaded. Seeded from UI-1's freshly
 * loaded items when the operator came through validation; loaded from the
 * server (batch, series, episodes) when the page was reopened from its URL.
 * Afterwards only bounded windows are re-read — never all rows on a timer.
 */
export function useUploadBatchData(
  batchId: string,
  initial: BatchForUpload | null,
  loaderOptions: LoaderOptions = {},
): UseUploadBatchData {
  const [state, setState] = useState<UploadBatchDataState>(() =>
    initial
      ? { status: 'ready', data: toData(initial, Date.now()) }
      : { status: 'loading' },
  );
  const [reloadError, setReloadError] = useState<UploadIssue | null>(null);
  const [reloadNonce, setReloadNonce] = useState(initial ? 0 : 1);
  const optionsRef = useRef(loaderOptions);
  const windowController = useRef<AbortController | null>(null);
  useEffect(() => {
    optionsRef.current = loaderOptions;
  });

  useEffect(() => {
    const controller = new AbortController();
    windowController.current = controller;
    return () => controller.abort();
  }, [batchId]);

  useEffect(() => {
    if (reloadNonce === 0) return undefined;
    const controller = new AbortController();
    const readAt = Date.now();
    loadBatchForUpload(batchId, {
      ...optionsRef.current,
      signal: controller.signal,
    })
      .then((loaded) => {
        if (controller.signal.aborted) return;
        setReloadError(null);
        setState((current) => {
          const next = toData(loaded, readAt);
          if (current.status !== 'ready')
            return { status: 'ready', data: next };
          const rows = mergeRows(
            current.data.rows,
            loaded.episodeItems,
            readAt,
          );
          return { status: 'ready', data: { ...next, rows } };
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const issue = issueFromApiError(error);
        // Only the FIRST load may fail into the error screen: replacing a
        // loaded batch would unmount the workspace and its upload session.
        setState((current) =>
          current.status === 'ready' ? current : { status: 'error', issue },
        );
        setReloadError(issue);
      });
    return () => controller.abort();
  }, [batchId, reloadNonce]);

  const refreshWindow = useCallback(
    (fromRowRef: number, toRowRef: number) => {
      const signal = windowController.current?.signal;
      const readAt = Date.now();
      loadEpisodeWindow(batchId, fromRowRef, toRowRef, {
        ...optionsRef.current,
        signal,
      })
        .then((items) => {
          if (signal?.aborted || items.length === 0) return;
          setState((current) => {
            if (current.status !== 'ready') return current;
            // An older response arriving late never overwrites a newer read.
            const rows = mergeRows(current.data.rows, items, readAt);
            return { status: 'ready', data: { ...current.data, rows } };
          });
        })
        .catch(() => {
          // A failed refresh keeps the last known rows; polling continues.
        });
    },
    [batchId],
  );

  const reload = useCallback(() => {
    setState((current) =>
      current.status === 'error' ? { status: 'loading' } : current,
    );
    setReloadNonce((value) => value + 1);
  }, []);

  return { state, reloadError, refreshWindow, reload };
}
