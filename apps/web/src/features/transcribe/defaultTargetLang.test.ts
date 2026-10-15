import { describe, expect, it } from 'vitest';

import { getDefaultTargetLang } from './defaultTargetLang';

describe('getDefaultTargetLang', () => {
  it.each([
    [['ru-RU'], 'ru'],
    [['de-AT', 'en-US'], 'de'],
    [['UK'], 'uk'],
    // The first preference is not supported, the second one is.
    [['ja-JP', 'pl-PL'], 'pl'],
    [['ja-JP'], 'en'],
    [[], 'en'],
  ])('maps %j to %s', (preferred, expected) => {
    expect(getDefaultTargetLang(preferred)).toBe(expected);
  });
});
