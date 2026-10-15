import Anthropic, {
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  type ClientOptions,
} from '@anthropic-ai/sdk';

import { ProviderAbortedError, UpstreamError, UpstreamTimeoutError } from '../errors';
import type { LlmProvider } from './types';

const PROVIDER = 'anthropic';

export interface AnthropicLlmOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** Replaces the HTTP client — tests pass a fake to exercise the SDK without network. */
  fetch?: ClientOptions['fetch'];
}

export function createAnthropicLlmProvider({
  apiKey,
  model,
  timeoutMs,
  fetch,
}: AnthropicLlmOptions): LlmProvider {
  const client = new Anthropic({
    apiKey,
    fetch,
    timeout: timeoutMs,
    // Same as the OpenAI provider: no hidden retries multiplying the worst-case latency.
    maxRetries: 0,
  });

  return {
    model,
    async complete({ system, prompt, maxTokens, signal }) {
      let message: Anthropic.Message;
      try {
        message = await client.messages.create(
          {
            model,
            max_tokens: maxTokens,
            system,
            messages: [{ role: 'user', content: prompt }],
            // Translation and summary don't need reasoning; thinking tokens would cost money,
            // add latency and eat into `max_tokens`, risking a truncated result.
            thinking: { type: 'disabled' },
          },
          { signal },
        );
      } catch (error) {
        throw toProviderError(error);
      }

      const stopReason = message.stop_reason ?? 'unknown';
      // A partial translation looks like a complete one to the user — fail loudly instead.
      if (stopReason === 'max_tokens') {
        throw new UpstreamError(PROVIDER, 'LLM output truncated');
      }
      if (stopReason === 'refusal') {
        throw new UpstreamError(PROVIDER, 'LLM refused the request');
      }

      return {
        text: message.content
          .filter((block) => block.type === 'text')
          .map((block) => block.text)
          .join(''),
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
        },
        stopReason,
      };
    },
  };
}

/** Maps SDK errors to the provider-neutral errors the routes understand. */
function toProviderError(error: unknown): unknown {
  // Order matters: both classes below extend APIError.
  if (error instanceof APIUserAbortError) {
    return new ProviderAbortedError('LLM call aborted by the client', { cause: error });
  }
  if (error instanceof APIConnectionTimeoutError) {
    return new UpstreamTimeoutError(PROVIDER, 'Anthropic request timed out', { cause: error });
  }
  if (error instanceof APIError) {
    const reason = error.status === undefined ? 'connection failed' : `status ${error.status}`;
    return new UpstreamError(PROVIDER, `Anthropic request failed: ${reason}`, { cause: error });
  }
  // Anything else is a bug on our side — let it surface as a 500.
  return error;
}
