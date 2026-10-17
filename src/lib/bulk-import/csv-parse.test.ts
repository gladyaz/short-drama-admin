import { describe, expect, it } from 'vitest';
import { parseCsv, type CsvParseResult } from './csv-parse';

function records(result: CsvParseResult) {
  if (!result.ok) {
    throw new Error(`expected ok, got: ${result.error.message}`);
  }
  return result.records;
}

describe('parseCsv', () => {
  it('reads plain records with their starting line numbers', () => {
    expect(records(parseCsv('a,b,c\n1,2,3\n4,5,6'))).toEqual([
      { line: 1, fields: ['a', 'b', 'c'] },
      { line: 2, fields: ['1', '2', '3'] },
      { line: 3, fields: ['4', '5', '6'] },
    ]);
  });

  it('keeps a comma inside a quoted value', () => {
    expect(records(parseCsv('t,c\n"Hello, world",x'))[1]!.fields).toEqual([
      'Hello, world',
      'x',
    ]);
  });

  it('unescapes doubled quotes inside a quoted value', () => {
    expect(
      records(parseCsv('t\n"She said ""halo"" twice"'))[1]!.fields,
    ).toEqual(['She said "halo" twice']);
  });

  it('treats a quoted empty value as an empty field', () => {
    expect(records(parseCsv('a,b,c\n"",x,""'))[1]!.fields).toEqual([
      '',
      'x',
      '',
    ]);
  });

  it('accepts CRLF, LF and lone CR line endings', () => {
    const expected = [
      { line: 1, fields: ['a', 'b'] },
      { line: 2, fields: ['1', '2'] },
    ];
    expect(records(parseCsv('a,b\r\n1,2\r\n'))).toEqual(expected);
    expect(records(parseCsv('a,b\n1,2\n'))).toEqual(expected);
    expect(records(parseCsv('a,b\r1,2'))).toEqual(expected);
  });

  it('keeps line breaks inside a quoted value and counts lines across them', () => {
    const result = records(parseCsv('a,b\r\n"line one\r\nline two",x\r\n3,4'));

    expect(result[1]).toEqual({
      line: 2,
      fields: ['line one\r\nline two', 'x'],
    });
    expect(result[2]).toEqual({ line: 4, fields: ['3', '4'] });
  });

  it('preserves surrounding whitespace exactly (no trimming)', () => {
    expect(records(parseCsv('a,b\n  x , y'))[1]!.fields).toEqual([
      '  x ',
      ' y',
    ]);
  });

  it('ignores a UTF-8 byte-order mark', () => {
    expect(records(parseCsv('﻿series_id,x\nA,1'))[0]!.fields).toEqual([
      'series_id',
      'x',
    ]);
  });

  it('keeps non-ASCII text verbatim', () => {
    expect(records(parseCsv('t\n"Cinta, café 爱"'))[1]!.fields).toEqual([
      'Cinta, café 爱',
    ]);
  });

  it('skips blank lines and all-empty rows', () => {
    expect(records(parseCsv('a,b\n\n1,2\n,\n\r\n3,4\n,,\n'))).toEqual([
      { line: 1, fields: ['a', 'b'] },
      { line: 3, fields: ['1', '2'] },
      { line: 6, fields: ['3', '4'] },
    ]);
  });

  it('returns ragged rows as-is so the caller can report the column count', () => {
    expect(records(parseCsv('a,b,c\n1,2'))[1]!.fields).toEqual(['1', '2']);
  });

  it('returns no records for empty input', () => {
    expect(records(parseCsv(''))).toEqual([]);
  });

  describe('malformed input', () => {
    it('rejects an unclosed quoted value, naming the line it started on', () => {
      const result = parseCsv('a,b\n1,"never closed\n2,3');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.line).toBe(2);
        expect(result.error.message).toMatch(/never closed/);
      }
    });

    it('rejects text after a closing quote', () => {
      const result = parseCsv('a,b\n"x"y,2');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.line).toBe(2);
      }
    });

    it('rejects a bare quote inside an unquoted value', () => {
      const result = parseCsv('a,b\n5" screen,2');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.message).toMatch(/inside an unquoted value/);
      }
    });
  });

  it('parses tens of thousands of rows quickly', () => {
    const row =
      'LOVE001,"Title, with comma",1,romance,zh,true,LOVE001_EP01.mp4';
    const text = ['h1,h2,h3,h4,h5,h6,h7', ...Array(25_000).fill(row)].join(
      '\r\n',
    );

    const started = performance.now();
    const result = records(parseCsv(text));
    const elapsed = performance.now() - started;

    expect(result).toHaveLength(25_001);
    expect(result[25_000]!.fields[1]).toBe('Title, with comma');
    expect(elapsed).toBeLessThan(2000);
  });
});
