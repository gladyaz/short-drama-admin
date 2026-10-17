import type { RegistrationResult } from './registration';

/**
 * Whether a registered batch may move on to the upload phase (UI-2).
 *
 * Mirrors the backend's own prepare-uploads preflight gates that UI-1 can
 * observe: every declared row is registered (`registrationComplete`) and no
 * series or episode row is `invalid` (`IMPORT_BATCH_HAS_INVALID_ROWS`).
 * Warnings never block; `skipped_exists` episodes are not blockers — they
 * simply need no upload.
 */
export interface ReadyGate {
  eligible: boolean;
  registrationComplete: boolean;
  invalidSeries: number;
  invalidEpisodes: number;
  skippedEpisodes: number;
  /** Episodes that will become new videos once uploaded. */
  newEpisodes: number;
  rowsWithWarnings: number;
}

export function computeReadyGate(result: RegistrationResult): ReadyGate {
  const invalidSeries = result.seriesItems.filter(
    (item) => item.disposition === 'invalid',
  ).length;
  let invalidEpisodes = 0;
  let skippedEpisodes = 0;
  let newEpisodes = 0;
  for (const item of result.episodeItems) {
    if (item.disposition === 'invalid') invalidEpisodes += 1;
    else if (item.disposition === 'skipped_exists') skippedEpisodes += 1;
    else newEpisodes += 1;
  }
  const rowsWithWarnings = [
    ...result.seriesItems,
    ...result.episodeItems,
  ].filter(
    (item) =>
      item.disposition !== 'invalid' &&
      item.issues.some((issue) => issue.severity === 'warning'),
  ).length;
  const registrationComplete = result.batch.registrationComplete;

  return {
    eligible:
      registrationComplete && invalidSeries === 0 && invalidEpisodes === 0,
    registrationComplete,
    invalidSeries,
    invalidEpisodes,
    skippedEpisodes,
    newEpisodes,
    rowsWithWarnings,
  };
}
