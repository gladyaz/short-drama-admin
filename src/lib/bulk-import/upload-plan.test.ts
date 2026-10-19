import { describe, expect, it } from 'vitest';
import { metadataOnlyFile } from '../../test/bulk-import-fixtures';
import type { ImportIngestionState } from '../api/import-batches';
import {
  checkFileForRow,
  countIngestion,
  matchFilesForRows,
  type ServerEpisodeRow,
} from './upload-plan';
import { buildUploadRows, freshestState } from './upload-rows';
import type { SessionSnapshot } from './upload-session-types';

function row(
  rowRef: number,
  seriesId: string,
  sourceFilename: string,
  ingestionState: ImportIngestionState,
  sourceSizeBytes = 100,
): ServerEpisodeRow {
  return {
    rowRef,
    seriesId,
    episodeNumber: rowRef + 1,
    title: `Episode ${rowRef + 1}`,
    sourceFilename,
    sourceSizeBytes,
    mediaId: null,
    ingestionState,
  };
}

describe('checkFileForRow', () => {
  const target = row(0, 'A', 'EP01.mp4', 'awaiting_upload', 100);

  it('accepts the registered file', () => {
    expect(checkFileForRow(metadataOnlyFile('EP01.mp4', 100), target)).toEqual({
      ok: true,
    });
  });

  it.each([
    ['no file', undefined, 'FILE_REQUIRED'],
    ['another name', metadataOnlyFile('EP02.mp4', 100), 'FILE_MISMATCH'],
    ['another size', metadataOnlyFile('EP01.mp4', 101), 'FILE_MISMATCH'],
  ])('refuses %s', (_label, file, code) => {
    expect(checkFileForRow(file, target)).toEqual(
      expect.objectContaining({ ok: false, code }),
    );
  });

  it('refuses a file whose size differs from the signed upload size', () => {
    expect(
      checkFileForRow(metadataOnlyFile('EP01.mp4', 100), target, 99),
    ).toEqual(expect.objectContaining({ ok: false, code: 'FILE_MISMATCH' }));
  });
});

describe('matchFilesForRows (re-selection after a reload)', () => {
  it('matches only rows that still need an upload', () => {
    const rows = [
      row(0, 'A', 'EP01.mp4', 'ready'),
      row(1, 'A', 'EP02.mp4', 'awaiting_upload'),
      row(2, 'A', 'EP03.mp4', 'not_prepared'),
    ];

    const result = matchFilesForRows(rows, [
      metadataOnlyFile('EP01.mp4', 100),
      metadataOnlyFile('EP02.mp4', 100),
    ]);

    expect([...result.files.keys()]).toEqual([1]);
    expect(result.unresolved.get(2)?.code).toBe('FILE_REQUIRED');
    expect(result.unresolved.has(0)).toBe(false);
  });

  it("never hands a finished series' folder file to another series", () => {
    // Series A is done; series B still needs EP01.mp4. The only EP01.mp4
    // selected sits in A's folder — it must NOT be used for B.
    const rows = [
      row(0, 'A', 'EP01.mp4', 'ready'),
      row(1, 'B', 'EP01.mp4', 'not_prepared'),
    ];

    const result = matchFilesForRows(rows, [
      metadataOnlyFile('EP01.mp4', 100, 'drop/A/EP01.mp4'),
    ]);

    expect(result.files.size).toBe(0);
    expect(result.unresolved.get(1)?.code).toBe('FILE_REQUIRED');
  });

  it('rejects a same-named file of a different size', () => {
    const rows = [row(0, 'A', 'EP01.mp4', 'awaiting_upload', 100)];

    const result = matchFilesForRows(rows, [metadataOnlyFile('EP01.mp4', 5)]);

    expect(result.files.size).toBe(0);
    expect(result.unresolved.get(0)?.code).toBe('FILE_MISMATCH');
  });
});

describe('countIngestion', () => {
  it('counts by ingestion state and derives rows still needing upload', () => {
    expect(
      countIngestion([
        { ingestionState: 'not_prepared' },
        { ingestionState: 'awaiting_upload' },
        { ingestionState: 'ready' },
        { ingestionState: 'skipped_exists' },
      ]),
    ).toEqual(
      expect.objectContaining({
        total: 4,
        notPrepared: 1,
        awaitingUpload: 1,
        ready: 1,
        skipped: 1,
        needsUpload: 2,
      }),
    );
  });
});

function snapshotWith(status: 'uploading' | 'error'): SessionSnapshot {
  return {
    phase: 'running',
    pauseReason: null,
    rows: new Map([
      [
        0,
        {
          status,
          mediaId: 'media-1',
          issue:
            status === 'error'
              ? { code: 'UPLOAD_FAILED', message: 'The upload failed.' }
              : null,
          uploaded: false,
        },
      ],
    ]),
    serverStates: new Map(),
    activeRowRefs: [],
    sessionBytes: 0,
    version: 1,
  };
}

describe('upload rows: server vs local state', () => {
  const base = row(0, 'A', 'EP01.mp4', 'failed');

  it('the fresher source wins — a just-retried transcode beats an older failed read', () => {
    expect(
      freshestState(
        { ...base, readAt: 1000 },
        { state: 'processing', at: 2000 },
      ),
    ).toBe('processing');
    expect(
      freshestState(
        { ...base, readAt: 3000 },
        { state: 'processing', at: 2000 },
      ),
    ).toBe('failed');
  });

  it('an in-flight local action shows as uploading; a local error as failed', () => {
    const rows = new Map([
      [0, { ...base, ingestionState: 'awaiting_upload' as const }],
    ]);

    const [uploading] = buildUploadRows(
      rows,
      snapshotWith('uploading'),
      () => true,
    );
    const [failed] = buildUploadRows(rows, snapshotWith('error'), () => true);

    expect(uploading?.category).toBe('uploading');
    expect(uploading?.retryable).toBe(false);
    expect(failed?.category).toBe('failed');
    expect(failed?.issue?.code).toBe('UPLOAD_FAILED');
    expect(failed?.retryable).toBe(true);
  });

  it('a row that needs an upload but has no file says so', () => {
    const rows = new Map([
      [0, { ...base, ingestionState: 'not_prepared' as const }],
    ]);

    const [view] = buildUploadRows(rows, null, () => false);

    expect(view?.category).toBe('needs_upload');
    expect(view?.issue?.code).toBe('FILE_REQUIRED');
  });
});
