import { describe, expect, it } from 'vitest';
import { metadataOnlyFile } from '../../test/bulk-import-fixtures';
import {
  dedupeFiles,
  matchEpisodeFiles,
  type EpisodeFileRequest,
  type LocalFileLike,
} from './file-matching';

function request(
  key: number,
  seriesId: string,
  sourceFilename: string,
): EpisodeFileRequest {
  return { key, seriesId, sourceFilename };
}

describe('matchEpisodeFiles', () => {
  it('matches by exact basename and hands back the same File (with its size)', () => {
    const file = metadataOnlyFile('EP01.mp4', 1234);

    const { matches, stats } = matchEpisodeFiles(
      [request(2, 'A', 'EP01.mp4')],
      [file],
    );

    expect(matches.get(2)).toEqual({ status: 'matched', file, via: 'name' });
    expect(stats).toEqual(
      expect.objectContaining({ selectedFiles: 1, matchedFiles: 1 }),
    );
  });

  it('is case-sensitive', () => {
    const { matches } = matchEpisodeFiles(
      [request(2, 'A', 'EP01.mp4')],
      [metadataOnlyFile('ep01.MP4', 1)],
    );

    expect(matches.get(2)?.status).toBe('missing');
  });

  it('compares names after Unicode NFC (macOS hands out NFD names)', () => {
    const file = metadataOnlyFile('café.mp4', 5);

    const { matches } = matchEpisodeFiles(
      [request(2, 'A', 'café.mp4')],
      [file],
    );

    expect(matches.get(2)).toEqual({ status: 'matched', file, via: 'name' });
  });

  it('reports a missing file', () => {
    const { matches, stats } = matchEpisodeFiles(
      [request(2, 'A', 'EP01.mp4')],
      [metadataOnlyFile('other.mp4', 1)],
    );

    expect(matches.get(2)).toEqual({
      status: 'missing',
      inOtherSeriesFolders: false,
    });
    expect(stats.unreferencedFiles).toBe(1);
  });

  describe('the same basename in different series', () => {
    const requests = [request(2, 'A', 'EP01.mp4'), request(3, 'B', 'EP01.mp4')];

    it('is AMBIGUOUS with a plain multi-file pick (never silently assigned)', () => {
      const { matches } = matchEpisodeFiles(requests, [
        metadataOnlyFile('EP01.mp4', 10),
      ]);

      expect(matches.get(2)).toEqual(
        expect.objectContaining({
          status: 'ambiguous',
          reason: 'name-used-by-several-series',
        }),
      );
      expect(matches.get(3)?.status).toBe('ambiguous');
    });

    it('is ambiguous when two same-named files sit outside series folders', () => {
      const { matches } = matchEpisodeFiles(requests, [
        metadataOnlyFile('EP01.mp4', 10, 'drop/x/EP01.mp4'),
        metadataOnlyFile('EP01.mp4', 20, 'drop/y/EP01.mp4'),
      ]);

      expect(matches.get(2)).toEqual(
        expect.objectContaining({
          status: 'ambiguous',
          reason: 'several-with-name',
        }),
      );
    });

    it('is disambiguated by folders named after the series IDs', () => {
      const fileA = metadataOnlyFile('EP01.mp4', 10, 'drop/A/EP01.mp4');
      const fileB = metadataOnlyFile('EP01.mp4', 20, 'drop/B/EP01.mp4');

      const { matches, stats } = matchEpisodeFiles(requests, [fileB, fileA]);

      expect(matches.get(2)).toEqual({
        status: 'matched',
        file: fileA,
        via: 'series-folder',
      });
      expect(matches.get(3)).toEqual({
        status: 'matched',
        file: fileB,
        via: 'series-folder',
      });
      expect(stats.matchedFiles).toBe(2);
    });

    it('lets one series use its folder while the other uses the only loose file', () => {
      const inFolder = metadataOnlyFile('EP01.mp4', 10, 'drop/A/EP01.mp4');
      const loose = metadataOnlyFile('EP01.mp4', 20);

      const { matches } = matchEpisodeFiles(requests, [inFolder, loose]);

      expect(matches.get(2)).toEqual(
        expect.objectContaining({ file: inFolder, via: 'series-folder' }),
      );
      expect(matches.get(3)).toEqual(
        expect.objectContaining({ file: loose, via: 'name' }),
      );
    });

    it("never takes a file from another series' folder", () => {
      const { matches } = matchEpisodeFiles(
        [request(2, 'A', 'EP02.mp4'), request(3, 'B', 'EP01.mp4')],
        [metadataOnlyFile('EP01.mp4', 10, 'drop/A/EP01.mp4')],
      );

      expect(matches.get(3)).toEqual({
        status: 'missing',
        inOtherSeriesFolders: true,
      });
    });
  });

  it('treats a folder that names no manifest series as neutral', () => {
    const file = metadataOnlyFile('EP01.mp4', 10, 'drop/Unrelated/EP01.mp4');

    const { matches } = matchEpisodeFiles(
      [request(3, 'B', 'EP01.mp4')],
      [file],
    );

    expect(matches.get(3)).toEqual({ status: 'matched', file, via: 'name' });
  });

  it('two same-named files inside one series folder are ambiguous', () => {
    const { matches } = matchEpisodeFiles(
      [request(2, 'A', 'EP01.mp4')],
      [
        metadataOnlyFile('EP01.mp4', 1, 'A/EP01.mp4'),
        metadataOnlyFile('EP01.mp4', 2, 'A/old/EP01.mp4'),
      ],
    );

    expect(matches.get(2)).toEqual(
      expect.objectContaining({
        status: 'ambiguous',
        reason: 'several-in-series-folder',
      }),
    );
  });

  it('never treats image (poster) files or hidden files as videos', () => {
    const { matches, stats } = matchEpisodeFiles(
      [request(2, 'A', 'poster.jpg')],
      [
        metadataOnlyFile('poster.jpg', 1),
        metadataOnlyFile('.DS_Store', 1, 'A/.DS_Store'),
      ],
    );

    expect(matches.get(2)?.status).toBe('missing');
    expect(stats).toEqual(
      expect.objectContaining({
        imageFiles: 1,
        ignoredFiles: 1,
        unreferencedFiles: 0,
      }),
    );
  });

  it('de-duplicates the same file picked twice', () => {
    const file = metadataOnlyFile('EP01.mp4', 1);
    const again = metadataOnlyFile('EP01.mp4', 1);

    expect(dedupeFiles([file, again])).toHaveLength(1);
    expect(
      matchEpisodeFiles(
        [request(2, 'A', 'EP01.mp4')],
        [file, again],
      ).matches.get(2)?.status,
    ).toBe('matched');
  });

  it('reads only file metadata — never contents', () => {
    // metadataOnlyFile throws on any non-metadata access (arrayBuffer,
    // slice, stream, text, …); matching must complete regardless.
    const files: LocalFileLike[] = Array.from({ length: 50 }, (_, index) =>
      metadataOnlyFile(`EP${index}.mp4`, index + 1, `drop/A/EP${index}.mp4`),
    );

    expect(() =>
      matchEpisodeFiles(
        files.map((_, index) => request(index, 'A', `EP${index}.mp4`)),
        files,
      ),
    ).not.toThrow();
  });

  it('matches 20,000 rows against 20,000 files in linear time', () => {
    const count = 20_000;
    const files = Array.from({ length: count }, (_, index) =>
      metadataOnlyFile(
        `EP${index}.mp4`,
        index + 1,
        `drop/S${index % 100}/EP${index}.mp4`,
      ),
    );
    const requests = files.map((_, index) =>
      request(index, `S${index % 100}`, `EP${index}.mp4`),
    );

    const started = performance.now();
    const { stats } = matchEpisodeFiles(requests, files);
    const elapsed = performance.now() - started;

    expect(stats.matchedFiles).toBe(count);
    expect(elapsed).toBeLessThan(3000);
  });
});
