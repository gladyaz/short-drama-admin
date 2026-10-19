import type {
  ImportBatchDto,
  ImportEpisodeItemDto,
  ImportSeriesItemDto,
} from '../api/import-batches';
import { countIngestion, type IngestionCounts } from './upload-plan';

/**
 * Whether a registered batch may move on to uploading.
 *
 * Mirrors the backend's prepare-uploads preflight gates that the client can
 * observe: every declared row is registered (`registrationComplete`) and no
 * series or episode row is `invalid` (`IMPORT_BATCH_HAS_INVALID_ROWS`).
 * Warnings never block; `skipped_exists` episodes are not blockers.
 *
 * UI-2: the per-episode counts come from the backend's DERIVED
 * `ingestionState`, not from registration `disposition` — on a resumed batch
 * many `will_create` rows are already processing or ready, and must not be
 * counted as uploads still to do.
 */
export interface ReadyGateInput {
  batch: Pick<ImportBatchDto, 'registrationComplete'>;
  seriesItems: readonly Pick<ImportSeriesItemDto, 'disposition' | 'issues'>[];
  episodeItems: readonly Pick<
    ImportEpisodeItemDto,
    'disposition' | 'issues' | 'ingestionState'
  >[];
}

export interface ReadyGate {
  eligible: boolean;
  registrationComplete: boolean;
  invalidSeries: number;
  invalidEpisodes: number;
  /** Episodes by current ingestion state. */
  ingestion: IngestionCounts;
  rowsWithWarnings: number;
}

export function computeReadyGate(input: ReadyGateInput): ReadyGate {
  const invalidSeries = input.seriesItems.filter(
    (item) => item.disposition === 'invalid',
  ).length;
  const ingestion = countIngestion(input.episodeItems);
  const rowsWithWarnings = [...input.seriesItems, ...input.episodeItems].filter(
    (item) =>
      item.disposition !== 'invalid' &&
      item.issues.some((issue) => issue.severity === 'warning'),
  ).length;
  const registrationComplete = input.batch.registrationComplete;

  return {
    eligible:
      registrationComplete && invalidSeries === 0 && ingestion.invalid === 0,
    registrationComplete,
    invalidSeries,
    invalidEpisodes: ingestion.invalid,
    ingestion,
    rowsWithWarnings,
  };
}
