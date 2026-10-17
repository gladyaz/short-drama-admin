import { describe, expect, it } from 'vitest';
import {
  csvOf,
  episodeRow,
  GOLDEN_CSV_ROWS,
} from '../../test/bulk-import-fixtures';
import { parseManifestCsv, type ParsedManifestCsv } from './csv-manifest';
import { buildCsvTemplate } from './csv-template';
import type { ImportIssue } from './issues';

function allIssues(parsed: ParsedManifestCsv): ImportIssue[] {
  return [
    ...parsed.fileIssues,
    ...parsed.series.flatMap((draft) => draft.issues),
    ...parsed.episodes.flatMap((draft) => draft.issues),
  ];
}

function codes(parsed: ParsedManifestCsv): string[] {
  return allIssues(parsed).map((issue) => issue.code);
}

function blocking(parsed: ParsedManifestCsv): string[] {
  return allIssues(parsed)
    .filter((issue) => issue.blocksRegistration)
    .map((issue) => issue.code);
}

describe('parseManifestCsv', () => {
  it('maps the golden CSV onto the backend manifest rows (series merged per series_id)', () => {
    const parsed = parseManifestCsv(csvOf(GOLDEN_CSV_ROWS));

    expect(parsed.fileIssues).toEqual([]);
    expect(parsed.series.map((draft) => draft.fields)).toEqual([
      {
        seriesId: 'LOVE001',
        title: 'Cinta di Ujung Senja',
        sortOrder: 1,
        posterFilename: 'love001-poster.jpg',
        posterSizeBytes: 245760,
      },
      {
        seriesId: 'series-104',
        title: 'Malapetaka Datang: Benteng Bergerakku',
        sortOrder: null,
        posterFilename: null,
        posterSizeBytes: null,
      },
    ]);
    expect(parsed.episodes.map((draft) => draft.fields)).toEqual([
      expect.objectContaining({
        seriesId: 'LOVE001',
        episodeNumber: 2,
        contentKind: 'drama',
        declaredSizeBytes: 98765432,
      }),
      expect.objectContaining({
        seriesId: 'LOVE001',
        episodeNumber: 1,
        hasEmbeddedIndonesianSubtitle: true,
        contentKind: null,
        declaredSizeBytes: null,
      }),
    ]);
    // CSV lines are kept for display only.
    expect(parsed.episodes.map((draft) => draft.line)).toEqual([2, 3]);
  });

  it('accepts the downloadable template as-is', () => {
    const parsed = parseManifestCsv(buildCsvTemplate());

    expect(blocking(parsed)).toEqual([]);
    expect(parsed.series).toHaveLength(1);
    expect(parsed.episodes).toHaveLength(2);
  });

  it('keeps quoted commas, escaped quotes and line breaks inside values', () => {
    const parsed = parseManifestCsv(
      csvOf([episodeRow({ caption: 'Hello, "world"\nsecond line' })]),
    );

    expect(parsed.episodes[0]?.fields?.caption).toBe(
      'Hello, "world"\nsecond line',
    );
  });

  it('parses LF-only files the same as CRLF files', () => {
    const rows = [
      episodeRow(),
      episodeRow({ episode_number: '2', video_filename: 'b.mp4' }),
    ];
    const fieldsOf = (text: string) =>
      parseManifestCsv(text).episodes.map((draft) => draft.fields);

    expect(fieldsOf(csvOf(rows, '\n'))).toEqual(fieldsOf(csvOf(rows, '\r\n')));
  });

  it('applies NFC + trim to text and filenames, but keeps series_id verbatim', () => {
    const parsed = parseManifestCsv(
      csvOf([
        episodeRow({
          series_id: ' LOVE001',
          episode_title: '  café  ',
          video_filename: ' LOVE001_EP01.mp4 ',
        }),
      ]),
    );
    const fields = parsed.episodes[0]?.fields;

    expect(fields?.seriesId).toBe(' LOVE001');
    expect(fields?.title).toBe('café');
    expect(fields?.sourceFilename).toBe('LOVE001_EP01.mp4');
    expect(codes(parsed)).toContain('SERIES_ID_WHITESPACE');
    expect(blocking(parsed)).toEqual([]);
  });

  describe('header problems block everything', () => {
    it('a missing required column', () => {
      const text = csvOf([episodeRow()]).replace('caption,', '');
      const parsed = parseManifestCsv(text);

      expect(blocking(parsed)).toContain('CSV_COLUMN_MISSING');
      expect(parsed.episodes).toEqual([]);
    });

    it('a duplicate column', () => {
      const text = csvOf([episodeRow()]).replace(
        'series_id,',
        'series_id,series_id,',
      );

      expect(blocking(parseManifestCsv(text))).toContain(
        'CSV_HEADER_DUPLICATE',
      );
    });

    it('an unknown column is only a warning', () => {
      const parsed = parseManifestCsv(
        'series_id,notes,episode_number,episode_title,caption,channel_name,category,source_language,has_embedded_indonesian_subtitle,video_filename\r\n' +
          'A1,hi,1,T,C,Ch,drama,zh,false,a.mp4\r\n',
      );

      expect(codes(parsed)).toContain('CSV_COLUMN_UNKNOWN');
      expect(blocking(parsed)).toEqual([]);
      expect(parsed.episodes[0]?.fields).not.toBeNull();
    });

    it('accepts headers in any case and order', () => {
      const parsed = parseManifestCsv(
        'VIDEO_FILENAME,Series_ID,episode_number,episode_title,caption,channel_name,category,source_language,has_embedded_indonesian_subtitle\r\n' +
          'a.mp4,A1,1,T,C,Ch,drama,zh,false\r\n',
      );

      expect(parsed.episodes[0]?.fields).toEqual(
        expect.objectContaining({ seriesId: 'A1', sourceFilename: 'a.mp4' }),
      );
    });
  });

  it('reports malformed CSV text with its line', () => {
    const parsed = parseManifestCsv(`${csvOf([episodeRow()])}A1,"unclosed`);

    expect(blocking(parsed)).toEqual(['CSV_MALFORMED']);
    expect(parsed.fileIssues[0]?.message).toMatch(/Line 3/);
  });

  it('rejects a row with the wrong number of columns', () => {
    const parsed = parseManifestCsv(`${csvOf([episodeRow()])}A1,1,2\r\n`);

    expect(blocking(parsed)).toContain('ROW_COLUMN_COUNT');
  });

  it.each([
    ['episode_number', 'abc', 'FIELD_INVALID_INTEGER'],
    ['episode_number', '1.5', 'FIELD_INVALID_INTEGER'],
    ['episode_number', '0', 'FIELD_OUT_OF_RANGE'],
    ['episode_number', '2147483648', 'FIELD_OUT_OF_RANGE'],
    ['has_embedded_indonesian_subtitle', 'ya', 'FIELD_INVALID_BOOLEAN'],
    ['category', 'Romance', 'FIELD_INVALID_CHOICE'],
    ['content_kind', 'trailer', 'FIELD_INVALID_CHOICE'],
    ['episode_title', '   ', 'FIELD_REQUIRED'],
    ['caption', 'x'.repeat(2001), 'FIELD_TOO_LONG'],
    ['source_language', 'x'.repeat(21), 'FIELD_TOO_LONG'],
    ['video_filename', 'folder/EP01.mp4', 'FILENAME_UNSAFE'],
    ['video_filename', '..', 'FILENAME_UNSAFE'],
    ['video_size_bytes', '0', 'FIELD_OUT_OF_RANGE'],
    ['series_id', '', 'FIELD_REQUIRED'],
  ])('%s = %j → %s (blocking)', (column, value, code) => {
    const parsed = parseManifestCsv(csvOf([episodeRow({ [column]: value })]));

    expect(blocking(parsed)).toContain(code);
    expect(parsed.episodes[0]?.fields).toBeNull();
  });

  it('accepts the exact backend bounds', () => {
    const parsed = parseManifestCsv(
      csvOf([
        episodeRow({
          episode_number: '2147483647',
          caption: 'x'.repeat(2000),
          episode_title: 'y'.repeat(200),
          source_language: 'z'.repeat(20),
          video_size_bytes: '2147483647',
          content_kind: 'qa_fixture',
        }),
      ]),
    );

    expect(blocking(parsed)).toEqual([]);
  });

  it('flags an unsupported video extension without blocking (the server decides)', () => {
    const parsed = parseManifestCsv(
      csvOf([episodeRow({ video_filename: 'EP01.mov' })]),
    );

    expect(codes(parsed)).toContain('SOURCE_FILE_TYPE_UNSUPPORTED');
    expect(blocking(parsed)).toEqual([]);
  });

  describe('series details', () => {
    it('conflicting series values across rows are rejected', () => {
      const parsed = parseManifestCsv(
        csvOf([
          episodeRow({ series_title: 'Alpha' }),
          episodeRow({
            series_title: 'Beta',
            episode_number: '2',
            video_filename: 'b.mp4',
          }),
        ]),
      );

      expect(blocking(parsed)).toContain('SERIES_FIELD_CONFLICT');
      expect(parsed.series[0]?.fields).toBeNull();
    });

    it('repeating identical series values is fine', () => {
      const parsed = parseManifestCsv(
        csvOf([
          episodeRow({ series_title: 'Alpha', series_sort_order: '3' }),
          episodeRow({
            series_title: ' Alpha ',
            episode_number: '2',
            video_filename: 'b.mp4',
          }),
        ]),
      );

      expect(blocking(parsed)).toEqual([]);
      expect(parsed.series).toHaveLength(1);
      expect(parsed.series[0]?.fields?.sortOrder).toBe(3);
    });

    it('series details without a series_title are rejected', () => {
      const parsed = parseManifestCsv(
        csvOf([episodeRow({ series_sort_order: '1' })]),
      );

      expect(blocking(parsed)).toContain('SERIES_TITLE_REQUIRED');
    });

    it('a poster size without a poster file is rejected (backend 400)', () => {
      const parsed = parseManifestCsv(
        csvOf([episodeRow({ series_title: 'A', poster_size_bytes: '10' })]),
      );

      expect(blocking(parsed)).toContain('POSTER_SIZE_WITHOUT_FILENAME');
    });

    it('a series with no details in the CSV warns once that it must already exist', () => {
      const parsed = parseManifestCsv(
        csvOf([
          episodeRow(),
          episodeRow({ episode_number: '2', video_filename: 'b.mp4' }),
        ]),
      );

      expect(parsed.series).toEqual([]);
      expect(
        codes(parsed).filter((code) => code === 'SERIES_DETAILS_ABSENT'),
      ).toHaveLength(1);
      expect(blocking(parsed)).toEqual([]);
    });
  });

  it('mirrors duplicate episodes / files without blocking, keeping every row', () => {
    const parsed = parseManifestCsv(
      csvOf([episodeRow(), episodeRow(), episodeRow({ episode_number: '2' })]),
    );

    expect(parsed.episodes).toHaveLength(3);
    expect(codes(parsed)).toContain('DUPLICATE_EPISODE_IN_MANIFEST');
    expect(codes(parsed)).toContain('DUPLICATE_SOURCE_FILE_IN_SERIES');
    expect(blocking(parsed)).toEqual([]);
  });

  it('needs at least one episode row', () => {
    const parsed = parseManifestCsv(
      csvOf([{ series_id: 'A1', series_title: 'Alpha' }]),
    );

    expect(blocking(parsed)).toContain('MANIFEST_NO_EPISODES');
  });

  it('ignores a row with a series ID and nothing else, with a warning', () => {
    const parsed = parseManifestCsv(
      csvOf([episodeRow(), { series_id: 'LONELY' }]),
    );

    expect(codes(parsed)).toContain('ROW_NO_DETAILS');
    expect(blocking(parsed)).toEqual([]);
  });
});
