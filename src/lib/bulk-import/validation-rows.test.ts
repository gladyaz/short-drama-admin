import { describe, expect, it } from 'vitest';
import {
  csvOf,
  episodeRow,
  metadataOnlyFile,
} from '../../test/bulk-import-fixtures';
import type {
  ImportBatchDto,
  ImportEpisodeItemDto,
  ImportSeriesItemDto,
} from '../api/import-batches';
import { buildLocalImportModel } from './build-manifest';
import { parseManifestCsv } from './csv-manifest';
import { computeReadyGate } from './ready-gate';
import type { RegistrationResult } from './registration';
import {
  buildValidationRows,
  countRowStatuses,
  DEFAULT_ROW_FILTERS,
  filterRows,
  toServerClassification,
} from './validation-rows';

const BATCH: ImportBatchDto = {
  id: 'batch-1',
  name: null,
  manifestHash: `v1:${'0'.repeat(64)}`,
  seriesCount: 1,
  episodeCount: 2,
  registeredSeries: 1,
  registeredEpisodes: 2,
  registrationComplete: true,
  createdByUserId: 'admin-user-1',
  createdAt: '2026-10-17T00:00:00.000Z',
  updatedAt: '2026-10-17T00:00:00.000Z',
};

function seriesItem(
  overrides: Partial<ImportSeriesItemDto> = {},
): ImportSeriesItemDto {
  return {
    id: 's0',
    rowRef: 0,
    seriesId: 'LOVE001',
    payload: {},
    disposition: 'will_create',
    issues: [],
    createdAt: BATCH.createdAt,
    updatedAt: BATCH.updatedAt,
    ...overrides,
  };
}

function episodeItem(
  rowRef: number,
  overrides: Partial<ImportEpisodeItemDto> = {},
): ImportEpisodeItemDto {
  return {
    id: `e${rowRef}`,
    rowRef,
    seriesId: 'LOVE001',
    episodeNumber: rowRef + 1,
    payload: {},
    sourceFilename: `LOVE001_EP0${rowRef + 1}.mp4`,
    sourceSizeBytes: null,
    declaredSizeBytes: null,
    mediaId: null,
    disposition: 'will_create',
    issues: [],
    ingestionState: 'not_prepared',
    createdAt: BATCH.createdAt,
    updatedAt: BATCH.updatedAt,
    ...overrides,
  };
}

function result(
  episodes: ImportEpisodeItemDto[],
  series: ImportSeriesItemDto[] = [seriesItem()],
): RegistrationResult {
  return {
    batch: BATCH,
    created: true,
    seriesItems: series,
    episodeItems: episodes,
  };
}

/** Episode 2 (CSV line 2) has no selected file → local SOURCE_FILE_MISSING. */
const MODEL = buildLocalImportModel(
  parseManifestCsv(
    csvOf([
      episodeRow({
        series_title: 'Cinta',
        episode_number: '2',
        video_filename: 'LOVE001_EP02.mp4',
      }),
      episodeRow({ video_filename: 'LOVE001_EP01.mp4' }),
    ]),
  ),
  [metadataOnlyFile('LOVE001_EP01.mp4', 10)],
);

describe('buildValidationRows', () => {
  it('shows local findings until the server has classified the rows', () => {
    const rows = buildValidationRows(MODEL, null);
    const missing = rows.find((row) => row.episodeLabel === '2');

    expect(rows).toHaveLength(3);
    expect(missing).toEqual(
      expect.objectContaining({
        status: 'error',
        fileState: 'missing',
        serverChecked: false,
        disposition: null,
      }),
    );
    expect(missing?.issues.map((issue) => issue.source)).toEqual(['local']);
  });

  it("lets the server's classification win and drops mirrored local issues", () => {
    // Canonical order: episode 1 is rowRef 0, episode 2 is rowRef 1.
    const server = toServerClassification(
      result([
        episodeItem(0, {
          disposition: 'skipped_exists',
          issues: [
            {
              code: 'EPISODE_TITLE_MISMATCH',
              severity: 'warning',
              message: 'Different title.',
            },
          ],
        }),
        episodeItem(1, {
          disposition: 'invalid',
          issues: [
            {
              code: 'SOURCE_FILE_MISSING',
              severity: 'error',
              message: 'No selected file.',
            },
          ],
        }),
      ]),
    );

    const rows = buildValidationRows(MODEL, server);
    const first = rows.find((row) => row.episodeLabel === '1');
    const second = rows.find((row) => row.episodeLabel === '2');

    expect(first).toEqual(
      expect.objectContaining({
        status: 'skipped',
        disposition: 'skipped_exists',
        serverChecked: true,
      }),
    );
    expect(second?.status).toBe('error');
    expect(second?.issues).toEqual([
      expect.objectContaining({
        code: 'SOURCE_FILE_MISSING',
        source: 'server',
      }),
    ]);
  });

  it('a server warning on a valid row shows as a warning', () => {
    const server = toServerClassification(
      result(
        [episodeItem(0), episodeItem(1)],
        [
          seriesItem({
            disposition: 'existing',
            issues: [
              {
                code: 'SERIES_TITLE_MISMATCH',
                severity: 'warning',
                message: 'Different title.',
              },
            ],
          }),
        ],
      ),
    );

    const series = buildValidationRows(MODEL, server).find(
      (row) => row.kind === 'series',
    );

    expect(series).toEqual(
      expect.objectContaining({ status: 'warning', disposition: 'existing' }),
    );
  });
});

describe('filterRows / countRowStatuses', () => {
  const rows = buildValidationRows(MODEL, null);

  it('filters by status, type and search text', () => {
    expect(
      filterRows(rows, { ...DEFAULT_ROW_FILTERS, status: 'error' }),
    ).toHaveLength(1);
    expect(
      filterRows(rows, { ...DEFAULT_ROW_FILTERS, kind: 'series' }),
    ).toHaveLength(1);
    expect(
      filterRows(rows, { ...DEFAULT_ROW_FILTERS, search: 'ep02' }),
    ).toHaveLength(1);
  });

  it('counts rows per status', () => {
    expect(countRowStatuses(rows)).toEqual({
      error: 1,
      warning: 0,
      ready: 2,
      skipped: 0,
    });
  });
});

describe('computeReadyGate', () => {
  it('is eligible when registration is complete and nothing is invalid (warnings and skips allowed)', () => {
    const gate = computeReadyGate(
      result([
        episodeItem(0, {
          disposition: 'skipped_exists',
          ingestionState: 'skipped_exists',
          issues: [
            {
              code: 'EPISODE_TITLE_MISMATCH',
              severity: 'warning',
              message: '',
            },
          ],
        }),
        episodeItem(1),
      ]),
    );

    expect(gate).toEqual(
      expect.objectContaining({
        eligible: true,
        registrationComplete: true,
        invalidSeries: 0,
        invalidEpisodes: 0,
        rowsWithWarnings: 1,
      }),
    );
    expect(gate.ingestion).toEqual(
      expect.objectContaining({ skipped: 1, notPrepared: 1, needsUpload: 1 }),
    );
  });

  it('counts a resumed batch by ingestion state, not by disposition', () => {
    // Every row registered as will_create, but most are already done.
    const gate = computeReadyGate(
      result([
        episodeItem(0, { ingestionState: 'ready' }),
        episodeItem(1, { ingestionState: 'processing' }),
        episodeItem(2, { ingestionState: 'failed' }),
        episodeItem(3, { ingestionState: 'awaiting_upload' }),
      ]),
    );

    expect(gate.ingestion).toEqual(
      expect.objectContaining({
        ready: 1,
        processing: 1,
        failed: 1,
        awaitingUpload: 1,
        needsUpload: 1,
      }),
    );
  });

  it('reports zero uploads to do when every row is ready or skipped', () => {
    const gate = computeReadyGate(
      result([
        episodeItem(0, { ingestionState: 'ready' }),
        episodeItem(1, {
          disposition: 'skipped_exists',
          ingestionState: 'skipped_exists',
        }),
      ]),
    );

    expect(gate.ingestion.needsUpload).toBe(0);
  });

  it('is not eligible with any invalid row', () => {
    expect(
      computeReadyGate(
        result([
          episodeItem(0, { disposition: 'invalid', ingestionState: 'invalid' }),
        ]),
      ).eligible,
    ).toBe(false);
    expect(
      computeReadyGate(
        result([episodeItem(0)], [seriesItem({ disposition: 'invalid' })]),
      ).eligible,
    ).toBe(false);
  });

  it('is not eligible while registration is incomplete', () => {
    const incomplete: RegistrationResult = {
      ...result([episodeItem(0)]),
      batch: { ...BATCH, registrationComplete: false },
    };

    expect(computeReadyGate(incomplete).eligible).toBe(false);
  });
});
