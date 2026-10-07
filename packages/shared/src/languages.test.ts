import { describe, expect, it } from 'vitest';

import { LANGUAGE_CODES, LanguageCodeSchema, LANGUAGES } from './languages';

describe('LANGUAGES', () => {
  it('lists every supported code exactly once', () => {
    expect(LANGUAGES.map((language) => language.code)).toEqual(LANGUAGE_CODES);
  });

  it('has non-empty names for every language', () => {
    for (const language of LANGUAGES) {
      expect(language.name).not.toBe('');
      expect(language.nativeName).not.toBe('');
    }
  });
});

describe('LanguageCodeSchema', () => {
  it('accepts a supported code', () => {
    expect(LanguageCodeSchema.parse('uk')).toBe('uk');
  });

  it.each(['xx', 'EN', ''])('rejects %j', (code) => {
    expect(LanguageCodeSchema.safeParse(code).success).toBe(false);
  });
});
