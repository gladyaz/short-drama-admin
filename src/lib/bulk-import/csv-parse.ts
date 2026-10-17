/**
 * A strict RFC 4180 CSV reader for the bulk-import manifest (no dependency;
 * the repo has no CSV library and V1 needs only this much).
 *
 * - Fields are separated by `,`; records by CRLF, LF or a lone CR.
 * - A field that starts with `"` is quoted: it may contain `,`, line breaks
 *   and `""` (an escaped quote). The closing quote must be followed by a
 *   delimiter, a line break, or the end of input.
 * - A `"` inside an UNQUOTED field is rejected rather than guessed at, so a
 *   malformed sheet can never be silently split into the wrong columns.
 * - A leading UTF-8 byte-order mark (Excel's "CSV UTF-8") is ignored.
 * - Records whose fields are all empty (blank lines, `,,,,` rows Excel leaves
 *   behind) are skipped.
 *
 * Values are returned exactly as written — no trimming. Each record carries
 * the 1-based physical line it starts on, for operator-facing messages only.
 */

export interface CsvRecord {
  /** 1-based line where the record starts (line 1 is the header). */
  line: number;
  fields: string[];
}

export interface CsvParseError {
  line: number;
  message: string;
}

export type CsvParseResult =
  { ok: true; records: CsvRecord[] } | { ok: false; error: CsvParseError };

const BYTE_ORDER_MARK = 0xfeff;

export function parseCsv(text: string): CsvParseResult {
  const input = text.charCodeAt(0) === BYTE_ORDER_MARK ? text.slice(1) : text;
  const length = input.length;
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let index = 0;
  let line = 1;
  let recordLine = 1;

  for (;;) {
    if (input[index] === '"') {
      const quoted = readQuotedField(input, index, line);
      if (!quoted.ok) {
        return quoted;
      }
      fields.push(quoted.value);
      index = quoted.next;
      line = quoted.line;
      if (index < length && !isDelimiterOrBreak(input[index])) {
        return failure(
          line,
          `Line ${line}: unexpected text after a closing quote. Wrap the whole value in double quotes.`,
        );
      }
    } else {
      const start = index;
      while (index < length && !isDelimiterOrBreak(input[index])) {
        if (input[index] === '"') {
          return failure(
            line,
            `Line ${line}: a double quote appears inside an unquoted value. Wrap the value in double quotes and write each quote inside it as "".`,
          );
        }
        index += 1;
      }
      fields.push(input.slice(start, index));
    }

    if (index >= length) {
      pushRecord(records, recordLine, fields);
      return { ok: true, records };
    }
    if (input[index] === ',') {
      index += 1;
      continue;
    }

    index += input[index] === '\r' && input[index + 1] === '\n' ? 2 : 1;
    line += 1;
    pushRecord(records, recordLine, fields);
    fields = [];
    recordLine = line;
    if (index >= length) {
      return { ok: true, records };
    }
  }
}

type QuotedField =
  | { ok: true; value: string; next: number; line: number }
  | { ok: false; error: CsvParseError };

/** Reads a quoted field starting at the opening quote at `start`. */
function readQuotedField(
  input: string,
  start: number,
  startLine: number,
): QuotedField {
  let index = start + 1;
  let line = startLine;
  let value = '';
  let segmentStart = index;

  for (;;) {
    if (index >= input.length) {
      return failure(
        startLine,
        `Line ${startLine}: a quoted value is never closed. Check for a missing closing double quote.`,
      );
    }
    const char = input[index];
    if (char === '"') {
      if (input[index + 1] === '"') {
        value += input.slice(segmentStart, index + 1);
        index += 2;
        segmentStart = index;
        continue;
      }
      value += input.slice(segmentStart, index);
      return { ok: true, value, next: index + 1, line };
    }
    if (char === '\n' || (char === '\r' && input[index + 1] !== '\n')) {
      line += 1;
    }
    index += 1;
  }
}

function isDelimiterOrBreak(char: string | undefined): boolean {
  return char === ',' || char === '\n' || char === '\r';
}

function pushRecord(
  records: CsvRecord[],
  line: number,
  fields: string[],
): void {
  if (fields.some((field) => field !== '')) {
    records.push({ line, fields });
  }
}

function failure(
  line: number,
  message: string,
): { ok: false; error: CsvParseError } {
  return { ok: false, error: { line, message } };
}
