import { describe, expect, it } from 'vitest';

import { getLoginPath, safeReturnTo } from './return-to';

describe('safeReturnTo', () => {
  it.each(['/', '/jobs?x=1', '/?extraction=server#top'])('keeps the path %s', (path) => {
    expect(safeReturnTo(path)).toBe(path);
  });

  it.each([
    null,
    '',
    'jobs',
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    'javascript:alert(1)',
  ])('turns %j into /', (value) => {
    expect(safeReturnTo(value)).toBe('/');
  });
});

describe('getLoginPath', () => {
  it('leaves out the way back to the home page', () => {
    expect(getLoginPath('/')).toBe('/login');
  });

  it('encodes any other way back', () => {
    expect(getLoginPath('/?extraction=server')).toBe('/login?returnTo=%2F%3Fextraction%3Dserver');
  });
});
