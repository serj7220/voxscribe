import type { LlmUsage } from '../providers/llm';

/** Outcome of the LLM step (translation or summary) — for the response and the log line. */
export interface LlmStepResult {
  text: string;
  /** Summed over all calls. */
  usage: LlmUsage;
  promptVersion: string;
  /** Number of LLM calls: chunks for a translation, 1 for a summary, 0 for an empty transcript. */
  llmCalls: number;
}
