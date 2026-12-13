import { describe, expect, it } from 'vitest';

import { formatDuration, formatFileSize } from './format';

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [185.4, '3:05'],
    [3599.6, '1:00:00'],
    [5145, '1:25:45'],
  ])('%s s → %s', (sec, expected) => {
    expect(formatDuration(sec)).toBe(expected);
  });
});

describe('formatFileSize', () => {
  it.each([
    [10, '1 KB'],
    [18_900, '18 KB'],
    [5_880_000, '5.6 MB'],
    [458 * 1024 * 1024, '458 MB'],
  ])('%s bytes → %s', (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });
});
