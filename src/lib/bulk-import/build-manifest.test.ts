import { describe, expect, it } from 'vitest';
import {
  csvOf,
  episodeRow,
  GOLDEN_CSV_ROWS,
  GOLDEN_FILE_SIZES,
  GOLDEN_HASH,
  metadataOnlyFile,
  type CsvRow,
} from '../../test/bulk-import-fixtures';
import { buildLocalImportModel, manifestHashOf } from './build-manifest';
import { parseManifestCsv } from './csv-manifest';
import type { LocalFileLike } from './file-matching';

function goldenFiles(
  sizes: Readonly<Record<string, number>> = GOLDEN_FILE_SIZES,
): LocalFileLike[] {
  return Object.entries(sizes).map(([name, size]) =>
    metadataOnlyFile(name, size),
  );
}

function modelOf(rows: readonly CsvRow[], files: readonly LocalFileLike[]) {
  return buildLocalImportModel(parseManifestCsv(csvOf(rows)), files);
}

async function hashOf(
  rows: readonly CsvRow[],
  files: readonly LocalFileLike[],
): Promise<string> {
  const { prepared } = modelOf(rows, files);
  if (!prepared) throw new Error('manifest not prepared');
  return manifestHashOf(prepared);
}

describe('CSV + selected files → backend manifest', () => {
  describe('golden-hash parity, end to end', () => {
    it('the golden CSV with matched files hashes to the backend golden hash', async () => {
      await expect(hashOf(GOLDEN_CSV_ROWS, goldenFiles())).resolves.toBe(
        GOLDEN_HASH,
      );
    });

    it('any CSV row order gives the same hash and the same rowRefs', async () => {
      const reversed = [...GOLDEN_CSV_ROWS].reverse();
      const forwardModel = modelOf(GOLDEN_CSV_ROWS, goldenFiles());
      const reversedModel = modelOf(reversed, goldenFiles());
      const refsByEpisode = (model: typeof forwardModel) =>
        model.prepared?.episodeRows.map((row) => [row.rowRef, row.tuple[1]]);

      await expect(hashOf(reversed, goldenFiles())).resolves.toBe(GOLDEN_HASH);
      expect(refsByEpisode(reversedModel)).toEqual(refsByEpisode(forwardModel));
      expect(refsByEpisode(forwardModel)).toEqual([
        [0, 1],
        [1, 2],
      ]);
    });

    it('rowRef is the canonical position, not the CSV line', () => {
      const model = modelOf(GOLDEN_CSV_ROWS, goldenFiles());
      const first = model.prepared?.episodeRows[0];

      // Episode 1 is on CSV line 3 but is canonical rowRef 0.
      expect(first?.rowRef).toBe(0);
      expect(model.episodes[first?.sourceIndex ?? -1]?.draft.line).toBe(3);
    });

    it('a decomposed (NFD) spelling in the CSV hashes identically', async () => {
      const rows = GOLDEN_CSV_ROWS.map((row, index) =>
        index === 0 ? { ...row, caption: 'Pertemuan kedua di café.' } : row,
      );

      await expect(hashOf(rows, goldenFiles())).resolves.toBe(GOLDEN_HASH);
    });

    it('a different selected file size changes the hash', async () => {
      await expect(
        hashOf(
          GOLDEN_CSV_ROWS,
          goldenFiles({ ...GOLDEN_FILE_SIZES, 'LOVE001_EP01.mp4': 104857601 }),
        ),
      ).resolves.not.toBe(GOLDEN_HASH);
    });

    it('a different filename changes the hash', async () => {
      const rows = GOLDEN_CSV_ROWS.map((row, index) =>
        index === 1 ? { ...row, video_filename: 'LOVE001_EP01_v2.mp4' } : row,
      );

      await expect(
        hashOf(rows, [
          metadataOnlyFile('LOVE001_EP01_v2.mp4', 104857600),
          metadataOnlyFile('LOVE001_EP02.mp4', 98765432),
        ]),
      ).resolves.not.toBe(GOLDEN_HASH);
    });

    it('exact duplicate rows are kept as separate rows', () => {
      const model = modelOf(
        [episodeRow(), episodeRow()],
        [metadataOnlyFile('LOVE001_EP01.mp4', 10)],
      );

      expect(model.prepared?.episodeRows.map((row) => row.rowRef)).toEqual([
        0, 1,
      ]);
      expect(model.prepared?.manifest.episodes).toHaveLength(2);
    });
  });

  describe('source size', () => {
    it('comes from the matched File.size', () => {
      const model = modelOf(
        [episodeRow()],
        [metadataOnlyFile('LOVE001_EP01.mp4', 4242)],
      );

      expect(model.episodes[0]?.sourceSizeBytes).toBe(4242);
      expect(model.prepared?.manifest.episodes[0]?.sourceSizeBytes).toBe(4242);
    });

    it('is null for a missing file, which is flagged but not blocking', () => {
      const model = modelOf([episodeRow()], []);

      expect(model.episodes[0]?.sourceSizeBytes).toBeNull();
      expect(model.prepared?.manifest.episodes[0]?.sourceSizeBytes).toBeNull();
      expect(model.episodes[0]?.issues.map((issue) => issue.code)).toContain(
        'SOURCE_FILE_MISSING',
      );
      expect(model.summary.filesMissing).toBe(1);
    });

    it('a declared-size mismatch is flagged but not blocking', () => {
      const model = modelOf(
        [episodeRow({ video_size_bytes: '99' })],
        [metadataOnlyFile('LOVE001_EP01.mp4', 100)],
      );

      expect(model.prepared).not.toBeNull();
      expect(model.episodes[0]?.issues.map((issue) => issue.code)).toContain(
        'SOURCE_SIZE_MISMATCH',
      );
    });

    it('an empty or over-limit file blocks (the backend would answer 400)', () => {
      expect(
        modelOf([episodeRow()], [metadataOnlyFile('LOVE001_EP01.mp4', 0)])
          .prepared,
      ).toBeNull();
      expect(
        modelOf(
          [episodeRow()],
          [metadataOnlyFile('LOVE001_EP01.mp4', 2_147_483_648)],
        ).prepared,
      ).toBeNull();
    });

    it('an ambiguous match blocks instead of guessing', () => {
      const model = modelOf(
        [
          episodeRow({ series_id: 'A', video_filename: 'EP01.mp4' }),
          episodeRow({ series_id: 'B', video_filename: 'EP01.mp4' }),
        ],
        [metadataOnlyFile('EP01.mp4', 5)],
      );

      expect(model.prepared).toBeNull();
      expect(model.summary.filesAmbiguous).toBe(2);
      expect(model.summary.blockingErrors).toBe(2);
    });
  });

  it('builds no manifest while any blocking issue exists', () => {
    const model = modelOf([episodeRow({ category: 'Romance' })], []);

    expect(model.prepared).toBeNull();
    expect(model.summary.blockingErrors).toBeGreaterThan(0);
  });

  it('handles 100 series / 8,000 episodes quickly, reading no file bytes', async () => {
    const rows: CsvRow[] = [];
    const files: LocalFileLike[] = [];
    for (let series = 0; series < 100; series += 1) {
      for (let episode = 1; episode <= 80; episode += 1) {
        const name = `EP${String(episode).padStart(3, '0')}.mp4`;
        rows.push(
          episodeRow({
            series_id: `SERIES${series}`,
            series_title: episode === 1 ? `Series ${series}` : '',
            episode_number: String(episode),
            episode_title: `Episode ${episode}`,
            video_filename: name,
          }),
        );
        files.push(
          metadataOnlyFile(
            name,
            1000 + episode,
            `drop/SERIES${series}/${name}`,
          ),
        );
      }
    }
    const text = csvOf(rows);

    const started = performance.now();
    const model = buildLocalImportModel(parseManifestCsv(text), files);
    const hash = model.prepared ? await manifestHashOf(model.prepared) : null;
    const elapsed = performance.now() - started;

    expect(model.summary).toEqual(
      expect.objectContaining({
        seriesCount: 100,
        episodeCount: 8000,
        filesMatched: 8000,
        blockingErrors: 0,
      }),
    );
    expect(hash).toMatch(/^v1:[0-9a-f]{64}$/);
    expect(elapsed).toBeLessThan(5000);
  });
});
