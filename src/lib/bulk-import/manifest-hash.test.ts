import { describe, expect, it } from 'vitest';
import {
  canonicalEpisodeRows,
  canonicalManifestJson,
  canonicalSeriesRows,
  computeManifestHash,
  normalizeManifestFilename,
  type Manifest,
  type ManifestEpisodeRow,
  type ManifestSeriesRow,
} from './manifest-hash';

/**
 * PARITY with the backend's `src/bulk-import/manifest-hash.spec.ts`
 * (Slice 2B-3). The golden manifest, canonical JSON and hash below are
 * copied verbatim from that spec — the backend's cross-implementation
 * contract. If this file ever needs a different constant to pass, the admin
 * client is NOT hashing like the backend and every batch would fail prepare
 * with `IMPORT_MANIFEST_MISMATCH`: fix the port, never the constant.
 */
const GOLDEN_SERIES: ManifestSeriesRow[] = [
  {
    seriesId: 'LOVE001',
    title: 'Cinta di Ujung Senja',
    sortOrder: 1,
    posterFilename: 'love001-poster.jpg',
    posterSizeBytes: 245760,
  },
  { seriesId: 'series-104', title: 'Malapetaka Datang: Benteng Bergerakku' },
];

const EPISODE_2: ManifestEpisodeRow = {
  seriesId: 'LOVE001',
  episodeNumber: 2,
  title: 'Kafe di Ujung Jalan',
  // Precomposed "é" (U+00E9).
  caption: 'Pertemuan kedua di caf\u00e9.',
  channelName: 'Red Panda Drama',
  category: 'romance',
  sourceLanguage: 'zh',
  hasEmbeddedIndonesianSubtitle: true,
  contentKind: 'drama',
  sourceFilename: 'LOVE001_EP02.mp4',
  sourceSizeBytes: 98765432,
  declaredSizeBytes: 98765432,
};

const EPISODE_1: ManifestEpisodeRow = {
  seriesId: 'LOVE001',
  episodeNumber: 1,
  title: 'Pertemuan Pertama',
  caption: 'Awal dari segalanya.',
  channelName: 'Red Panda Drama',
  category: 'romance',
  sourceLanguage: 'zh',
  hasEmbeddedIndonesianSubtitle: true,
  sourceFilename: 'LOVE001_EP01.mp4',
  sourceSizeBytes: 104857600,
};

const GOLDEN_MANIFEST: Manifest = {
  series: GOLDEN_SERIES,
  episodes: [EPISODE_2, EPISODE_1],
};

const GOLDEN_CANONICAL_JSON =
  '{"series":[["LOVE001","Cinta di Ujung Senja",1,"love001-poster.jpg",245760],' +
  '["series-104","Malapetaka Datang: Benteng Bergerakku",null,null,null]],' +
  '"episodes":[["LOVE001",1,"Pertemuan Pertama","Awal dari segalanya.","Red Panda Drama","romance","zh",true,null,"LOVE001_EP01.mp4",104857600,null],' +
  '["LOVE001",2,"Kafe di Ujung Jalan","Pertemuan kedua di caf\u00e9.","Red Panda Drama","romance","zh",true,"drama","LOVE001_EP02.mp4",98765432,98765432]]}';

const GOLDEN_HASH =
  'v1:13284bfd405b1f305ea1e099bffba9a359c76caff5886184ee051605492854ba';

describe('manifest hash (V1) — backend parity', () => {
  describe('golden vector', () => {
    it('produces the exact canonical JSON', () => {
      expect(canonicalManifestJson(GOLDEN_MANIFEST)).toBe(
        GOLDEN_CANONICAL_JSON,
      );
    });

    it('produces the exact backend hash', async () => {
      await expect(computeManifestHash(GOLDEN_MANIFEST)).resolves.toBe(
        GOLDEN_HASH,
      );
    });

    it('has the documented format', () => {
      expect(GOLDEN_HASH).toMatch(/^v1:[0-9a-f]{64}$/);
    });
  });

  describe('things that must NOT change the hash', () => {
    it('row order', async () => {
      await expect(
        computeManifestHash({
          series: [...GOLDEN_SERIES].reverse(),
          episodes: [EPISODE_1, EPISODE_2],
        }),
      ).resolves.toBe(GOLDEN_HASH);
    });

    it('object property order', async () => {
      const reordered: ManifestEpisodeRow = {
        declaredSizeBytes: EPISODE_2.declaredSizeBytes,
        sourceSizeBytes: EPISODE_2.sourceSizeBytes,
        sourceFilename: EPISODE_2.sourceFilename,
        contentKind: EPISODE_2.contentKind,
        hasEmbeddedIndonesianSubtitle: EPISODE_2.hasEmbeddedIndonesianSubtitle,
        sourceLanguage: EPISODE_2.sourceLanguage,
        category: EPISODE_2.category,
        channelName: EPISODE_2.channelName,
        caption: EPISODE_2.caption,
        title: EPISODE_2.title,
        episodeNumber: EPISODE_2.episodeNumber,
        seriesId: EPISODE_2.seriesId,
      };

      await expect(
        computeManifestHash({
          series: GOLDEN_SERIES,
          episodes: [reordered, EPISODE_1],
        }),
      ).resolves.toBe(GOLDEN_HASH);
    });

    it('leading/trailing whitespace', async () => {
      await expect(
        computeManifestHash({
          series: [
            {
              ...GOLDEN_SERIES[0]!,
              title: '\n Cinta di Ujung Senja  ',
              posterFilename: ' love001-poster.jpg ',
            },
            GOLDEN_SERIES[1]!,
          ],
          episodes: [
            { ...EPISODE_2, title: '  Kafe di Ujung Jalan ' },
            EPISODE_1,
          ],
        }),
      ).resolves.toBe(GOLDEN_HASH);
    });

    it('a canonically equivalent Unicode spelling (decomposed é)', async () => {
      const decomposed = 'Pertemuan kedua di cafe\u0301.';
      expect(decomposed).not.toBe(EPISODE_2.caption);

      await expect(
        computeManifestHash({
          series: GOLDEN_SERIES,
          episodes: [{ ...EPISODE_2, caption: decomposed }, EPISODE_1],
        }),
      ).resolves.toBe(GOLDEN_HASH);
    });

    it('unknown extra properties (e.g. a CSV line number)', async () => {
      const withExtras = {
        ...EPISODE_1,
        notes: 'ignored',
        csvLine: 7,
      } as ManifestEpisodeRow;

      await expect(
        computeManifestHash({
          series: GOLDEN_SERIES,
          episodes: [EPISODE_2, withExtras],
        }),
      ).resolves.toBe(GOLDEN_HASH);
    });

    it('an absent optional value vs an explicit null', async () => {
      await expect(
        computeManifestHash({
          series: [
            GOLDEN_SERIES[0]!,
            {
              ...GOLDEN_SERIES[1]!,
              sortOrder: null,
              posterFilename: null,
              posterSizeBytes: null,
            },
          ],
          episodes: [
            EPISODE_2,
            { ...EPISODE_1, contentKind: null, declaredSizeBytes: null },
          ],
        }),
      ).resolves.toBe(GOLDEN_HASH);
    });

    it('a directory prefix on a filename (basename only)', async () => {
      await expect(
        computeManifestHash({
          series: GOLDEN_SERIES,
          episodes: [
            EPISODE_2,
            { ...EPISODE_1, sourceFilename: 'C:\\import\\LOVE001_EP01.mp4' },
          ],
        }),
      ).resolves.toBe(GOLDEN_HASH);
    });
  });

  describe('things that MUST change the hash', () => {
    it.each<[string, Manifest]>([
      [
        'a source filename',
        {
          series: GOLDEN_SERIES,
          episodes: [
            EPISODE_2,
            { ...EPISODE_1, sourceFilename: 'LOVE001_EP01_v2.mp4' },
          ],
        },
      ],
      [
        'filename case',
        {
          series: GOLDEN_SERIES,
          episodes: [
            EPISODE_2,
            { ...EPISODE_1, sourceFilename: 'love001_ep01.mp4' },
          ],
        },
      ],
      [
        'sourceSizeBytes (the selected file size)',
        {
          series: GOLDEN_SERIES,
          episodes: [EPISODE_2, { ...EPISODE_1, sourceSizeBytes: 104857601 }],
        },
      ],
      [
        'declaredSizeBytes',
        {
          series: GOLDEN_SERIES,
          episodes: [{ ...EPISODE_2, declaredSizeBytes: 1 }, EPISODE_1],
        },
      ],
      [
        'episode metadata',
        {
          series: GOLDEN_SERIES,
          episodes: [EPISODE_2, { ...EPISODE_1, caption: 'Berbeda.' }],
        },
      ],
      [
        'series metadata',
        {
          series: [
            { ...GOLDEN_SERIES[0]!, title: 'Judul Lain' },
            GOLDEN_SERIES[1]!,
          ],
          episodes: [EPISODE_2, EPISODE_1],
        },
      ],
      [
        'title case',
        {
          series: [
            { ...GOLDEN_SERIES[0]!, title: 'cinta di ujung senja' },
            GOLDEN_SERIES[1]!,
          ],
          episodes: [EPISODE_2, EPISODE_1],
        },
      ],
      [
        'internal whitespace',
        {
          series: [
            { ...GOLDEN_SERIES[0]!, title: 'Cinta di  Ujung Senja' },
            GOLDEN_SERIES[1]!,
          ],
          episodes: [EPISODE_2, EPISODE_1],
        },
      ],
      [
        'seriesId whitespace (identifiers are verbatim)',
        {
          series: [
            { ...GOLDEN_SERIES[0]!, seriesId: 'LOVE001 ' },
            GOLDEN_SERIES[1]!,
          ],
          episodes: [EPISODE_2, EPISODE_1],
        },
      ],
      ['a removed row', { series: GOLDEN_SERIES, episodes: [EPISODE_2] }],
    ])('%s', async (_label, changed) => {
      await expect(computeManifestHash(changed)).resolves.not.toBe(GOLDEN_HASH);
    });
  });

  it('rejects a non-integer number rather than hashing it', async () => {
    await expect(
      computeManifestHash({
        series: [],
        episodes: [{ ...EPISODE_1, episodeNumber: 1.5 }],
      }),
    ).rejects.toThrow(TypeError);
  });

  it('normalizeManifestFilename keeps only the last path segment', () => {
    expect(normalizeManifestFilename(' a/b\\c.mp4 ')).toBe('c.mp4');
    expect(normalizeManifestFilename('plain.mp4')).toBe('plain.mp4');
    // Basename FIRST, then trim: whitespace after a separator is dropped.
    expect(normalizeManifestFilename('dir/ b.mp4')).toBe('b.mp4');
  });

  describe('canonical row order (rowRef)', () => {
    const SERIES_A: ManifestSeriesRow = { seriesId: 'A1', title: 'Alpha' };
    const SERIES_B: ManifestSeriesRow = { seriesId: 'B1', title: 'Bravo' };
    const SERIES_C: ManifestSeriesRow = {
      seriesId: 'C1',
      title: 'Charlie',
      posterFilename: 'c.jpg',
      posterSizeBytes: 9,
    };

    const rowRefBySeriesId = (
      input: ManifestSeriesRow[],
    ): Record<string, number> =>
      Object.fromEntries(
        canonicalSeriesRows(input).map((row) => [row.tuple[0], row.rowRef]),
      );

    it('reordering input rows keeps the same manifest hash', async () => {
      const forward = await computeManifestHash({
        series: [SERIES_A, SERIES_B, SERIES_C],
        episodes: [],
      });
      const shuffled = await computeManifestHash({
        series: [SERIES_C, SERIES_A, SERIES_B],
        episodes: [],
      });

      expect(shuffled).toBe(forward);
    });

    it('reordering input rows keeps every distinct row on the same rowRef', () => {
      const expected = { A1: 0, B1: 1, C1: 2 };

      expect(rowRefBySeriesId([SERIES_A, SERIES_B, SERIES_C])).toEqual(
        expected,
      );
      expect(rowRefBySeriesId([SERIES_C, SERIES_A, SERIES_B])).toEqual(
        expected,
      );
      expect(rowRefBySeriesId([SERIES_B, SERIES_C, SERIES_A])).toEqual(
        expected,
      );
    });

    it('rowRefs are exactly 0..n-1 and sourceIndex points back at the input row', () => {
      const input = [SERIES_C, SERIES_A, SERIES_B];

      const rows = canonicalSeriesRows(input);

      expect(rows.map((row) => row.rowRef)).toEqual([0, 1, 2]);
      for (const row of rows) {
        expect(input[row.sourceIndex]!.seriesId).toBe(row.tuple[0]);
      }
    });

    it('the canonical JSON lists tuples in rowRef order', () => {
      const input = [SERIES_C, SERIES_A, SERIES_B];

      expect(canonicalManifestJson({ series: input, episodes: [] })).toBe(
        JSON.stringify({
          series: canonicalSeriesRows(input).map((row) => row.tuple),
          episodes: [],
        }),
      );
    });

    it('exact-duplicate rows are NOT collapsed: two positions, and a different hash from one copy', async () => {
      const twin = { ...SERIES_B };
      const rows = canonicalSeriesRows([SERIES_B, SERIES_A, twin]);

      expect(rows.map((row) => [row.rowRef, row.tuple[0]])).toEqual([
        [0, 'A1'],
        [1, 'B1'],
        [2, 'B1'],
      ]);
      const withTwin = await computeManifestHash({
        series: [SERIES_B, SERIES_A, twin],
        episodes: [],
      });
      const withoutTwin = await computeManifestHash({
        series: [SERIES_B, SERIES_A],
        episodes: [],
      });
      expect(withTwin).not.toBe(withoutTwin);
    });

    it('episodes use the same canonical ordering, independent of input order', () => {
      const forward = canonicalEpisodeRows([EPISODE_1, EPISODE_2]);
      const backward = canonicalEpisodeRows([EPISODE_2, EPISODE_1]);

      expect(forward.map((row) => [row.rowRef, row.tuple[1]])).toEqual([
        [0, 1],
        [1, 2],
      ]);
      expect(backward.map((row) => [row.rowRef, row.tuple])).toEqual(
        forward.map((row) => [row.rowRef, row.tuple]),
      );
      // The golden episodes land on the same rowRefs as the backend's.
      expect(
        canonicalEpisodeRows(GOLDEN_MANIFEST.episodes).map((row) => [
          row.rowRef,
          row.sourceIndex,
        ]),
      ).toEqual([
        [0, 1],
        [1, 0],
      ]);
    });

    it('strings sort by UTF-16 code unit, not locale (uppercase before lowercase)', () => {
      const rows = canonicalSeriesRows([
        { seriesId: 'b', title: 'x' },
        { seriesId: 'B', title: 'x' },
        { seriesId: 'a', title: 'x' },
        { seriesId: 'É', title: 'x' },
      ]);

      expect(rows.map((row) => row.tuple[0])).toEqual(['B', 'a', 'b', 'É']);
    });
  });
});
