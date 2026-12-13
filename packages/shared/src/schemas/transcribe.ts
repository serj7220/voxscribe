import { z } from 'zod';

import { LanguageCodeSchema, SourceLanguageSchema } from '../languages';
import { OutputModeSchema } from './mode';

/**
 * Text fields of the `POST /api/transcribe` multipart request. The browser form and the API
 * validate with this one schema, so the rules can't drift apart.
 *
 * A flat object with cross-field checks rather than a union per mode: a form edits all fields
 * at once, and Phase 5 extends it with the file field. `.overwrite()` (unlike `.transform()`)
 * keeps it a `ZodObject`, so `.extend()` still works.
 */
export const TranscribeOptionsSchema = z
  .object({
    sourceLang: SourceLanguageSchema.default('auto'),
    mode: OutputModeSchema.default('transcript'),
    targetLang: LanguageCodeSchema.optional(),
  })
  .superRefine((options, ctx) => {
    if (options.mode === 'transcript') {
      return;
    }
    if (options.targetLang === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['targetLang'],
        message: 'Choose a target language.',
      });
    } else if (options.mode === 'translation' && options.sourceLang === options.targetLang) {
      ctx.addIssue({
        code: 'custom',
        path: ['targetLang'],
        message: 'The target language is the same as the source language — nothing to translate.',
      });
    }
  })
  // A target language means nothing for a transcript; drop it so it can't leak into the response.
  // Only `targetLang` is removed: keys added by `.extend()` (the form's file) must survive.
  .overwrite((options) => {
    if (options.mode !== 'transcript') {
      return options;
    }
    const { targetLang: _dropped, ...rest } = options;
    return rest;
  });

/** What the client sends (defaults not applied yet). */
export type TranscribeOptionsInput = z.input<typeof TranscribeOptionsSchema>;
/** What the server works with (defaults applied, `targetLang` stripped for transcripts). */
export type TranscribeOptions = z.output<typeof TranscribeOptionsSchema>;

const ResponseBaseSchema = z.object({
  /** The language the user selected (`auto` stays `auto`; detected-language reporting is out of scope). */
  sourceLang: SourceLanguageSchema,
  /** The transcript in the spoken language. May be empty if the audio contains no speech. */
  transcript: z.string(),
  /** Total server-side time for transcription and the LLM step, in milliseconds. */
  processingMs: z.number().int().nonnegative(),
  /**
   * The recording's length as the server measured it (ffprobe) — the length the quota was
   * charged for. Absent when the server could not measure it (no ffmpeg).
   */
  durationSec: z.number().positive().optional(),
});

/** Model ids, e.g. `gpt-4o-transcribe` (`fake` in tests and demos). */
export const ModelIdSchema = z.string().min(1);

const TokenCountSchema = z.number().int().nonnegative();

/** Tokens of the LLM step, summed over all its calls. */
export const LlmUsageSchema = z.object({
  llmInputTokens: TokenCountSchema,
  llmOutputTokens: TokenCountSchema,
});

const TranscriptResponseSchema = ResponseBaseSchema.extend({
  mode: z.literal('transcript'),
  models: z.object({ transcription: ModelIdSchema }),
});

const LlmResponseSchema = ResponseBaseSchema.extend({
  mode: z.enum(['translation', 'summary']),
  targetLang: LanguageCodeSchema,
  /** The translation or the summary. */
  output: z.string(),
  models: z.object({ transcription: ModelIdSchema, llm: ModelIdSchema }),
  /** Summed over all LLM calls (a long translation is split into several). */
  usage: LlmUsageSchema,
});

/**
 * Response of `POST /api/transcribe`. A union on `mode` (unlike the options): the response is
 * only read, and narrowing on `mode` gives the client `output`/`targetLang` without `?.` checks.
 */
export const TranscribeResponseSchema = z.discriminatedUnion('mode', [
  TranscriptResponseSchema,
  LlmResponseSchema,
]);

export type TranscribeResponse = z.infer<typeof TranscribeResponseSchema>;
