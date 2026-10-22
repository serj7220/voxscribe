import type { LanguageCode } from '@voxscribe/shared';

import { buildSummarizePrompt, SUMMARIZE_PROMPT_VERSION } from '../prompts/summarize';
import type { LlmProvider } from '../providers/llm';
import type { LlmStepResult } from './types';

export interface SummarizeInput {
  text: string;
  /** Omitted: in the language of the transcript (a recording transcribed with `auto`). */
  targetLang?: LanguageCode | undefined;
  signal?: AbortSignal;
}

export interface SummarizeDeps {
  llmProvider: LlmProvider;
  maxOutputTokens: number;
}

/**
 * Summarizes the whole transcript in one call. No chunking needed: the limit that forces a
 * translation into chunks is the *output* length, and a summary is short whatever the input;
 * the input of a 25 MB upload fits the context window easily. One call also sees the whole
 * recording, which a summary of summaries would not.
 */
export async function summarizeText(
  { text, targetLang, signal }: SummarizeInput,
  { llmProvider, maxOutputTokens }: SummarizeDeps,
): Promise<LlmStepResult> {
  // Nothing was said — nothing to summarize, and no reason to pay for a call.
  if (text.trim() === '') {
    return {
      text: '',
      usage: { inputTokens: 0, outputTokens: 0 },
      promptVersion: SUMMARIZE_PROMPT_VERSION,
      llmCalls: 0,
    };
  }

  const result = await llmProvider.complete({
    ...buildSummarizePrompt({ text, targetLang }),
    maxTokens: maxOutputTokens,
    ...(signal && { signal }),
  });

  return {
    text: result.text.trim(),
    usage: result.usage,
    promptVersion: SUMMARIZE_PROMPT_VERSION,
    llmCalls: 1,
  };
}
