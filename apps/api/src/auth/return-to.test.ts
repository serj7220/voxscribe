import { describe, expect, it } from 'vitest';

import { safeReturnTo } from './return-to';

describe('safeReturnTo', () => {
  it.each([
    ['/', '/'],
    ['/jobs', '/jobs'],
    ['/jobs?tab=result#top', '/jobs?tab=result#top'],
    ['/a/../b', '/b'],
  ])('keeps the path %s', (value, expected) => {
    expect(safeReturnTo(value)).toBe(expected);
  });

  it.each([
    ['an absolute URL', 'https://evil.com/'],
    ['a protocol-relative URL', '//evil.com'],
    ['a backslash trick', '/\\evil.com'],
    ['a tab hiding a double slash', '/\t/evil.com'],
    ['a newline', '/jobs\n'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a relative path', 'jobs'],
    ['an empty value', ''],
    ['a missing value', undefined],
    ['a repeated query parameter', ['/a', '/b']],
  ])('falls back to / for %s', (_case, value) => {
    expect(safeReturnTo(value)).toBe('/');
  });
});
