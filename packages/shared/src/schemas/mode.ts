import { z } from 'zod';

/**
 * What the user gets back:
 * - `transcript` — the text in the spoken language, no LLM call;
 * - `translation` — the full text in the target language;
 * - `summary` — a short overview in the target language.
 */
export const OUTPUT_MODES = ['transcript', 'translation', 'summary'] as const;

export const OutputModeSchema = z.enum(OUTPUT_MODES);

export type OutputMode = z.infer<typeof OutputModeSchema>;
