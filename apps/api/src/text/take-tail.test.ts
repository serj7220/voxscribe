import { describe, expect, it } from 'vitest';

import { takeTail } from './take-tail';

describe('takeTail', () => {
  it('returns the whole text when it fits', () => {
    expect(takeTail('  Short text. ', 100)).toBe('Short text.');
  });

  it('drops the partial word at the cut', () => {
    // The last 12 characters are "own fox ran." — "own" is the end of "brown".
    expect(takeTail('The quick brown fox ran.', 12)).toBe('fox ran.');
  });

  it('keeps the first word when the cut falls on a word boundary', () => {
    // The last 8 characters are "fox ran." and the character before them is a space.
    expect(takeTail('The quick brown fox ran.', 8)).toBe('fox ran.');
  });

  it('returns an empty string when no whole word fits', () => {
    expect(takeTail('Incomprehensibilities', 5)).toBe('');
  });
});
