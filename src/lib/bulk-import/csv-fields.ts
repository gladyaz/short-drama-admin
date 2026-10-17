import {
  BARE_FILENAME_PATTERN,
  FIELD_LENGTH,
  validatorLength,
} from './contract';
import { localIssue, type ImportIssue } from './issues';
import { normalizeManifestString } from './manifest-hash';

/**
 * Cell readers for the bulk-import CSV. Each mirrors one backend DTO rule
 * (see `contract.ts`) — no looser, no stricter — and records a readable,
 * column-named issue instead of throwing. Text is normalized exactly as the
 * backend's `normalizeText` transform does BEFORE it validates (NFC, then
 * trim), so a length check here measures the same string the server will.
 */

export interface LengthBounds {
  min: number;
  max: number;
}

export interface IntegerRange {
  min: number;
  max: number;
}

export interface CellReader {
  /** The raw cell, verbatim (`''` when the column is absent). */
  raw(column: string): string;
  isBlank(column: string): boolean;
  requiredText(column: string, bounds: LengthBounds): string | null;
  optionalInteger(column: string, range: IntegerRange): number | null;
  requiredInteger(column: string, range: IntegerRange): number | null;
  requiredBoolean(column: string): boolean | null;
  requiredChoice(column: string, allowed: readonly string[]): string | null;
  optionalChoice(column: string, allowed: readonly string[]): string | null;
  requiredFilename(column: string): string | null;
  optionalFilename(column: string): string | null;
  /** Every issue found so far, in reading order. */
  readonly issues: readonly ImportIssue[];
  /** Whether any read failed (the row cannot become a manifest row). */
  hasError(): boolean;
}

const WHOLE_NUMBER = /^\d+$/;
const NUMBER_FORMAT = new Intl.NumberFormat('en-US');

export function formatCount(value: number): string {
  return NUMBER_FORMAT.format(value);
}

export function createCellReader(
  cells: ReadonlyMap<string, string>,
  linePrefix: string,
): CellReader {
  const issues: ImportIssue[] = [];

  const raw = (column: string): string => cells.get(column) ?? '';
  const isBlank = (column: string): boolean => raw(column).trim() === '';
  const fail = (code: string, column: string, message: string): null => {
    issues.push(
      localIssue(code, 'error', `${linePrefix}${message}`, { field: column }),
    );
    return null;
  };
  const required = (column: string): null =>
    fail('FIELD_REQUIRED', column, `${column} is required.`);

  const requiredText = (column: string, bounds: LengthBounds) => {
    const value = normalizeManifestString(raw(column));
    const length = validatorLength(value);
    if (length < bounds.min) {
      return required(column);
    }
    if (length > bounds.max) {
      return fail(
        'FIELD_TOO_LONG',
        column,
        `${column} is longer than ${formatCount(bounds.max)} characters (${formatCount(length)}).`,
      );
    }
    return value;
  };

  const integer = (
    column: string,
    range: IntegerRange,
    isRequired: boolean,
  ): number | null => {
    const text = raw(column).trim();
    if (text === '') {
      return isRequired ? required(column) : null;
    }
    const value = Number(text);
    if (!WHOLE_NUMBER.test(text) || !Number.isSafeInteger(value)) {
      return fail(
        'FIELD_INVALID_INTEGER',
        column,
        `${column} must be a whole number (got "${text}").`,
      );
    }
    if (value < range.min || value > range.max) {
      return fail(
        'FIELD_OUT_OF_RANGE',
        column,
        `${column} must be between ${formatCount(range.min)} and ${formatCount(range.max)} (got ${formatCount(value)}).`,
      );
    }
    return value;
  };

  const requiredBoolean = (column: string): boolean | null => {
    const text = raw(column).trim();
    const lower = text.toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
    return text === ''
      ? required(column)
      : fail(
          'FIELD_INVALID_BOOLEAN',
          column,
          `${column} must be true or false (got "${text}").`,
        );
  };

  const choice = (
    column: string,
    allowed: readonly string[],
    isRequired: boolean,
  ): string | null => {
    const value = normalizeManifestString(raw(column));
    if (value === '') {
      return isRequired ? required(column) : null;
    }
    if (!allowed.includes(value)) {
      return fail(
        'FIELD_INVALID_CHOICE',
        column,
        `${column} must be one of ${allowed.join(', ')} (got "${value}").`,
      );
    }
    return value;
  };

  const filename = (column: string, isRequired: boolean): string | null => {
    // Same normalization the backend DTO applies before `@Matches`. A path
    // is REJECTED (not reduced to its basename): the backend answers any
    // `/` or `\` with a request-level 400.
    const value = normalizeManifestString(raw(column));
    if (value === '') {
      return isRequired ? required(column) : null;
    }
    if (validatorLength(value) > FIELD_LENGTH.filename.max) {
      return fail(
        'FIELD_TOO_LONG',
        column,
        `${column} is longer than ${FIELD_LENGTH.filename.max} characters.`,
      );
    }
    if (!BARE_FILENAME_PATTERN.test(value)) {
      return fail(
        'FILENAME_UNSAFE',
        column,
        `${column} must be a file name only — no folders ("/" or "\\"), no "." or "..", and no control characters (got "${value}").`,
      );
    }
    return value;
  };

  return {
    raw,
    isBlank,
    requiredText,
    optionalInteger: (column, range) => integer(column, range, false),
    requiredInteger: (column, range) => integer(column, range, true),
    requiredBoolean,
    requiredChoice: (column, allowed) => choice(column, allowed, true),
    optionalChoice: (column, allowed) => choice(column, allowed, false),
    requiredFilename: (column) => filename(column, true),
    optionalFilename: (column) => filename(column, false),
    issues,
    hasError: () => issues.length > 0,
  };
}
