import { z } from 'zod';

import { type SourceLanguage, SourceLanguageSchema } from '../languages';
import { LlmUsageSchema, ModelIdSchema, type TranscribeResponse } from './transcribe';

/** What `POST /api/jobs/:id/summary` summarizes for a finished result, and in which language. */
export interface SummarySource {
  /** Always the original transcript — never a translation, so its errors don't carry over. */
  text: string;
  /** `auto` — in the language of the recording, whatever it is. */
  lang: SourceLanguage;
}

/**
 * The one rule for both sides: the server summarizes this, the browser shows the button only
 * when it exists.
 *
 * - transcript → in the language the user chose for the recording (`auto` stays `auto`)
 * - translation → in the target language: the user asked for that language already
 * - summary → nothing, the result already is a summary
 */
export function getSummarySource(result: TranscribeResponse): SummarySource | undefined {
  switch (result.mode) {
    case 'transcript':
      return { text: result.transcript, lang: result.sourceLang };
    case 'translation':
      return { text: result.transcript, lang: result.targetLang };
    case 'summary':
      return undefined;
  }
}

/**
 * Response of `POST /api/jobs/:id/summary`. The summary is kept with the job, so a repeated
 * request gets the same body — the usage and the time of the call that made it.
 */
export const SummaryResponseSchema = z.object({
  /**
   * The language of the summary. For an `auto` source the server detects the transcript's
   * language; `auto` here means it couldn't tell (a short text, or a language we don't support)
   * and the summary follows the recording's language.
   */
  lang: SourceLanguageSchema,
  /** Empty when the recording contains no speech (no LLM call is made then). */
  summary: z.string(),
  model: ModelIdSchema,
  usage: LlmUsageSchema,
  /** Time of the LLM call, in milliseconds. */
  processingMs: z.number().int().nonnegative(),
});

export type SummaryResponse = z.infer<typeof SummaryResponseSchema>;
