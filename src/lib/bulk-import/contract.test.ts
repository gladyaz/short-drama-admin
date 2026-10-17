import { describe, expect, it } from 'vitest';
import { isSupportedSourceFilename, validatorLength } from './contract';

describe('validatorLength (mirrors validator.js isLength 13.15.35)', () => {
  it.each([
    ['plain ASCII', 'abc', 3],
    ['an astral emoji counts once', '😀', 1],
    ['emoji + variation selector counts once', '❤️', 1],
    ['a leading selector still counts', '️a', 2],
    ['a doubled selector counts once more', 'a️️', 2],
  ])('%s', (_label, value, expected) => {
    expect(validatorLength(value)).toBe(expected);
  });
});

describe('isSupportedSourceFilename', () => {
  it.each([
    ['EP01.mp4', true],
    ['EP01.MP4', true],
    ['EP01.mov', false],
    ['.mp4', false],
    ['mp4', false],
  ])('%s → %s', (name, expected) => {
    expect(isSupportedSourceFilename(name)).toBe(expected);
  });
});
