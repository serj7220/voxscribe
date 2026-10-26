import type { LanguageCode } from '@voxscribe/shared';
import { francAll } from 'franc-min';

/**
 * franc reports ISO 639-3 codes. A `Record` over our codes makes TypeScript flag a supported
 * language that has no mapping yet.
 */
const ISO_639_3: Record<LanguageCode, string> = {
  en: 'eng',
  ru: 'rus',
  uk: 'ukr',
  es: 'spa',
  de: 'deu',
  fr: 'fra',
  pl: 'pol',
};

const FROM_ISO_639_3 = new Map(
  Object.entries(ISO_639_3).map(([code, iso]) => [iso, code as LanguageCode]),
);

/**
 * Below this, trigram statistics are a guess (a short phrase can look like several languages).
 * A transcript of a few seconds is that short; anything longer is far above it.
 */
export const MIN_DETECTION_CHARS = 100;

/**
 * How close (franc's score, 1 = the best match) one of our languages must come to the best match
 * to win over a language we don't support. Close relatives share most trigrams: a short Russian
 * text can score Bulgarian 1, Russian 0.975. A genuinely different language stays further away:
 * Portuguese → Spanish 0.94, Bulgarian → Russian 0.82, Italian → Spanish 0.79.
 */
const NEAR_TIE_SCORE = 0.95;

/**
 * The language of a text, when it is one we support and the text is long enough to tell.
 * `undefined` otherwise — the caller falls back to letting the LLM follow the text.
 *
 * Statistical (franc's trigrams), offline and deterministic: an LLM asked to "write in the
 * language of the transcript" once summarized an English transcript in French.
 */
export function detectLanguage(text: string): LanguageCode | undefined {
  const trimmed = text.trim();
  if (trimmed.length < MIN_DETECTION_CHARS) {
    return undefined;
  }
  // Ranked best first; `[['und', 1]]` when franc can't tell.
  for (const [iso, score] of francAll(trimmed, { minLength: MIN_DETECTION_CHARS })) {
    if (score < NEAR_TIE_SCORE) {
      // A language we don't support (e.g. Italian) gives nothing, not the nearest of ours.
      return undefined;
    }
    const code = FROM_ISO_639_3.get(iso);
    if (code) {
      return code;
    }
  }
  return undefined;
}
