import { setTimeout as delay } from 'node:timers/promises';

import { ProviderAbortedError, UpstreamError, UpstreamTimeoutError } from '../errors';
import type { LlmInput, LlmProvider } from './types';

const PROVIDER = 'fake';

export interface FakeLlmOptions {
  /** Builds the output from the input. By default echoes the prompt with a `[fake]` prefix. */
  transform?: (input: LlmInput) => string;
  /**
   * Simulated processing time; aborting the signal during the delay cancels the call.
   * A function lets tests give chunks different delays, so they finish out of order.
   */
  delayMs?: number | ((input: LlmInput) => number);
  /** Simulate a vendor failure instead of returning text. */
  fail?: 'upstream' | 'timeout';
}

/**
 * Deterministic provider for tests, CI and running the app without an API key.
 * It never touches the network. Echoing the prompt lets tests assert which text went into
 * which call and in what order the results were joined.
 */
export function createFakeLlmProvider({
  transform = ({ prompt }) => `[fake] ${prompt}`,
  delayMs = 0,
  fail,
}: FakeLlmOptions = {}): LlmProvider {
  return {
    model: 'fake',
    async complete(input) {
      try {
        const ms = typeof delayMs === 'function' ? delayMs(input) : delayMs;
        await delay(ms, undefined, { signal: input.signal });
      } catch (error) {
        throw new ProviderAbortedError('LLM call aborted by the client', { cause: error });
      }

      if (fail === 'upstream') {
        throw new UpstreamError(PROVIDER, 'Simulated upstream failure');
      }
      if (fail === 'timeout') {
        throw new UpstreamTimeoutError(PROVIDER, 'Simulated upstream timeout');
      }

      const text = transform(input);
      return {
        text,
        // Rough "4 characters per token" estimate: deterministic, good enough for summing tests.
        usage: {
          inputTokens: estimateTokens(input.system + input.prompt),
          outputTokens: estimateTokens(text),
        },
        stopReason: 'end_turn',
      };
    },
  };
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
