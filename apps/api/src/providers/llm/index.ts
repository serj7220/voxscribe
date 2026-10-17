import type { Env } from '../../config/env';
import { createAnthropicLlmProvider } from './anthropic';
import { createFakeLlmProvider } from './fake';
import type { LlmProvider } from './types';

export type * from './types';

/** Picks the provider configured by `LLM_PROVIDER`. */
export function createLlmProvider(env: Env): LlmProvider {
  switch (env.LLM_PROVIDER) {
    case 'anthropic':
      return createAnthropicLlmProvider({
        apiKey: env.ANTHROPIC_API_KEY,
        model: env.ANTHROPIC_MODEL,
        timeoutMs: env.LLM_TIMEOUT_MS,
      });
    case 'fake':
      return createFakeLlmProvider({ delayMs: env.FAKE_DELAY_MS });
  }
}
