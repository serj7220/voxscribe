import type { LanguageCode, SourceLanguage } from '@voxscribe/shared';

import { mapWithConcurrency } from '../lib/map-with-concurrency';
import { buildTranslatePrompt, TRANSLATE_PROMPT_VERSION } from '../prompts/translate';
import type { LlmProvider } from '../providers/llm';
import { splitIntoChunks } from '../text/split-into-chunks';
import { takeTail } from '../text/take-tail';
import type { LlmStepResult } from './types';

/** How much of the previous source chunk each call sees as read-only context. */
const CONTEXT_CHARS = 300;

export interface TranslateInput {
  text: string;
  sourceLang: SourceLanguage;
  targetLang: LanguageCode;
  signal?: AbortSignal;
  /**
   * Called with `(0, total)` once the text is split, then after every translated chunk.
   * Not called for an empty text (there are no chunks).
   */
  onProgress?: (done: number, total: number) => void;
}

export interface TranslateDeps {
  llmProvider: LlmProvider;
  maxOutputTokens: number;
  chunkChars: number;
  concurrency: number;
}

/**
 * Translates the full text. Unlike a summary, a translation is as long as its source, so one
 * call would hit the output-token limit on long transcripts; the text is split into chunks that
 * are translated in parallel (bounded by `concurrency`) and joined back in the original order.
 */
export async function translateText(
  { text, sourceLang, targetLang, signal, onProgress }: TranslateInput,
  { llmProvider, maxOutputTokens, chunkChars, concurrency }: TranslateDeps,
): Promise<LlmStepResult> {
  const chunks = splitIntoChunks(text, chunkChars);
  let done = 0;
  if (chunks.length > 0) {
    onProgress?.(done, chunks.length);
  }

  const results = await mapWithConcurrency(
    chunks,
    concurrency,
    async (chunk, index, chunkSignal) => {
      const previous = chunks[index - 1];
      const prompt = buildTranslatePrompt({
        text: chunk,
        sourceLang,
        targetLang,
        // The *source* tail, not the previous translation: chunks run in parallel, so the
        // translation of the previous chunk isn't available yet.
        ...(previous !== undefined && { previousContext: takeTail(previous, CONTEXT_CHARS) }),
      });
      const result = await llmProvider.complete({
        ...prompt,
        maxTokens: maxOutputTokens,
        signal: chunkSignal,
      });
      // Counted on completion, so the number grows by one whatever order the chunks finish in.
      onProgress?.(++done, chunks.length);
      return result;
    },
    signal,
  );

  return {
    text: results.map((result) => result.text.trim()).join(' '),
    usage: {
      inputTokens: results.reduce((sum, result) => sum + result.usage.inputTokens, 0),
      outputTokens: results.reduce((sum, result) => sum + result.usage.outputTokens, 0),
    },
    promptVersion: TRANSLATE_PROMPT_VERSION,
    llmCalls: chunks.length,
  };
}
