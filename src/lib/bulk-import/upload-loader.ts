import {
  fetchImportBatch,
  fetchImportBatchItems,
  type ImportBatchDto,
  type ImportEpisodeItemDto,
  type ImportSeriesItemDto,
} from '../api/import-batches';
import { MAX_IMPORT_ITEMS_PAGE_SIZE } from './contract';
import {
  createDefaultRateLimiter,
  withRetry,
  type RateLimiter,
  type Sleep,
} from './request-pacing';

/**
 * Read-only loaders for the upload stage: the whole batch when the page is
 * reopened from its URL (no CSV, no files — server state only), and a
 * bounded window of episode rows for targeted refreshes. Every request is
 * paced and transient failures are retried; nothing here mints URLs.
 */

export interface BatchForUpload {
  batch: ImportBatchDto;
  seriesItems: ImportSeriesItemDto[];
  episodeItems: ImportEpisodeItemDto[];
}

export interface LoaderOptions {
  signal?: AbortSignal;
  limiter?: RateLimiter;
  wait?: Sleep;
}

/** Most pages a targeted window refresh may read (200 rows each). */
export const MAX_WINDOW_PAGES = 3;

type Caller = <T>(request: () => Promise<T>) => Promise<T>;

function caller(options: LoaderOptions): Caller {
  const limiter = options.limiter ?? createDefaultRateLimiter();
  return (request) =>
    withRetry(
      async () => {
        await limiter.acquire(options.signal);
        return request();
      },
      { wait: options.wait, signal: options.signal },
    );
}

export async function loadBatchForUpload(
  batchId: string,
  options: LoaderOptions = {},
): Promise<BatchForUpload> {
  const call = caller(options);
  const batch = await call(() =>
    fetchImportBatch(batchId, { signal: options.signal }),
  );
  const seriesItems: ImportSeriesItemDto[] = [];
  const episodeItems: ImportEpisodeItemDto[] = [];
  for (const kind of ['series', 'episodes'] as const) {
    let afterRowRef: number | undefined;
    for (;;) {
      const page = await call(() =>
        fetchImportBatchItems(
          batchId,
          { kind, limit: MAX_IMPORT_ITEMS_PAGE_SIZE, afterRowRef },
          { signal: options.signal },
        ),
      );
      if (page.kind === 'series') seriesItems.push(...page.items);
      else episodeItems.push(...page.items);
      if (page.nextAfterRowRef === null) break;
      afterRowRef = page.nextAfterRowRef;
    }
  }
  return { batch, seriesItems, episodeItems };
}

/**
 * Episode rows with `fromRowRef <= rowRef <= toRowRef`, read in at most
 * {@link MAX_WINDOW_PAGES} pages — a refresh of what the operator is looking
 * at, never the whole batch.
 */
export async function loadEpisodeWindow(
  batchId: string,
  fromRowRef: number,
  toRowRef: number,
  options: LoaderOptions = {},
): Promise<ImportEpisodeItemDto[]> {
  const call = caller(options);
  const items: ImportEpisodeItemDto[] = [];
  let afterRowRef = fromRowRef > 0 ? fromRowRef - 1 : undefined;
  for (let page = 0; page < MAX_WINDOW_PAGES; page += 1) {
    const response = await call(() =>
      fetchImportBatchItems(
        batchId,
        { kind: 'episodes', limit: MAX_IMPORT_ITEMS_PAGE_SIZE, afterRowRef },
        { signal: options.signal },
      ),
    );
    if (response.kind !== 'episodes') break;
    items.push(...response.items.filter((item) => item.rowRef <= toRowRef));
    const last = response.items[response.items.length - 1];
    if (response.nextAfterRowRef === null || !last || last.rowRef >= toRowRef) {
      break;
    }
    afterRowRef = response.nextAfterRowRef;
  }
  return items;
}
