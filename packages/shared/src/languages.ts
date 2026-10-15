import { z } from 'zod';

/** ISO 639-1 codes of the languages the app supports, in display order. */
export const LANGUAGE_CODES = ['en', 'ru', 'uk', 'es', 'de', 'fr', 'pl'] as const;

export const LanguageCodeSchema = z.enum(LANGUAGE_CODES);

export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

/** Spoken language of the upload: a supported language, or `auto` to let the model detect it. */
export const SourceLanguageSchema = z.union([LanguageCodeSchema, z.literal('auto')]);

export type SourceLanguage = z.infer<typeof SourceLanguageSchema>;

export interface Language {
  code: LanguageCode;
  /** English name, e.g. `German`. */
  name: string;
  /** Name in the language itself, e.g. `Deutsch`. */
  nativeName: string;
}

// Keyed by code, so TypeScript flags a code added to `LANGUAGE_CODES` without names.
const NAMES: Record<LanguageCode, Omit<Language, 'code'>> = {
  en: { name: 'English', nativeName: 'English' },
  ru: { name: 'Russian', nativeName: 'Русский' },
  uk: { name: 'Ukrainian', nativeName: 'Українська' },
  es: { name: 'Spanish', nativeName: 'Español' },
  de: { name: 'German', nativeName: 'Deutsch' },
  fr: { name: 'French', nativeName: 'Français' },
  pl: { name: 'Polish', nativeName: 'Polski' },
};

export const SUPPORTED_LANGUAGES: readonly Language[] = LANGUAGE_CODES.map((code) => ({
  code,
  ...NAMES[code],
}));

export function getLanguage(code: LanguageCode): Language {
  return { code, ...NAMES[code] };
}
