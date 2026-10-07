import { z } from 'zod';

/** ISO 639-1 codes of the languages the app supports. Stub list — used from M2. */
export const LANGUAGE_CODES = ['en', 'ru', 'uk', 'es', 'de', 'fr', 'pl'] as const;

export const LanguageCodeSchema = z.enum(LANGUAGE_CODES);

export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

export interface Language {
  code: LanguageCode;
  /** English name, e.g. `German`. */
  name: string;
  /** Name in the language itself, e.g. `Deutsch`. */
  nativeName: string;
}

export const LANGUAGES: readonly Language[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'uk', name: 'Ukrainian', nativeName: 'Українська' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
];
