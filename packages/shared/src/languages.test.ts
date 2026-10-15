import { describe, expect, it } from 'vitest';

import {
  getLanguage,
  LANGUAGE_CODES,
  LanguageCodeSchema,
  SourceLanguageSchema,
  SUPPORTED_LANGUAGES,
} from './languages';

describe('SUPPORTED_LANGUAGES', () => {
  it('lists every supported code exactly once, in order', () => {
    expect(SUPPORTED_LANGUAGES.map((language) => language.code)).toEqual(LANGUAGE_CODES);
  });

  it('has non-empty names for every language', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      expect(language.name).not.toBe('');
      expect(language.nativeName).not.toBe('');
    }
  });
});

describe('getLanguage', () => {
  it('returns the language for a code', () => {
    expect(getLanguage('de')).toEqual({ code: 'de', name: 'German', nativeName: 'Deutsch' });
  });
});

describe('LanguageCodeSchema', () => {
  it('accepts a supported code', () => {
    expect(LanguageCodeSchema.parse('uk')).toBe('uk');
  });

  it.each(['xx', 'EN', '', 'auto'])('rejects %j', (code) => {
    expect(LanguageCodeSchema.safeParse(code).success).toBe(false);
  });
});

describe('SourceLanguageSchema', () => {
  it.each(['auto', 'ru'])('accepts %j', (code) => {
    expect(SourceLanguageSchema.parse(code)).toBe(code);
  });

  it.each(['xx', 'AUTO', ''])('rejects %j', (code) => {
    expect(SourceLanguageSchema.safeParse(code).success).toBe(false);
  });
});
