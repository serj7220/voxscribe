import { describe, expect, it } from 'vitest';

import { ProviderAbortedError, UpstreamError, UpstreamTimeoutError } from '../errors';
import { createFakeLlmProvider } from './fake';

const input = { system: 'sys', prompt: 'Hello.', maxTokens: 100 };

describe('createFakeLlmProvider', () => {
  it('echoes the prompt by default with deterministic usage', async () => {
    const provider = createFakeLlmProvider();

    expect(provider.model).toBe('fake');
    await expect(provider.complete(input)).resolves.toEqual({
      text: '[fake] Hello.',
      // "sysHello." = 9 chars → 3 tokens; "[fake] Hello." = 13 chars → 4 tokens.
      usage: { inputTokens: 3, outputTokens: 4 },
      stopReason: 'end_turn',
    });
  });

  it('uses the configured transform', async () => {
    const provider = createFakeLlmProvider({ transform: ({ prompt }) => prompt.toUpperCase() });

    await expect(provider.complete(input)).resolves.toMatchObject({ text: 'HELLO.' });
  });

  it('lets the delay depend on the input', async () => {
    const provider = createFakeLlmProvider({
      delayMs: ({ prompt }) => (prompt === 'slow' ? 30 : 0),
    });
    const finished: string[] = [];

    await Promise.all(
      ['slow', 'fast'].map(async (prompt) => {
        await provider.complete({ ...input, prompt });
        finished.push(prompt);
      }),
    );

    expect(finished).toEqual(['fast', 'slow']);
  });

  it('throws UpstreamError when configured to fail', async () => {
    const provider = createFakeLlmProvider({ fail: 'upstream' });

    await expect(provider.complete(input)).rejects.toBeInstanceOf(UpstreamError);
  });

  it('throws UpstreamTimeoutError when configured to time out', async () => {
    const provider = createFakeLlmProvider({ fail: 'timeout' });

    await expect(provider.complete(input)).rejects.toBeInstanceOf(UpstreamTimeoutError);
  });

  it('throws ProviderAbortedError when the signal fires during the delay', async () => {
    const provider = createFakeLlmProvider({ delayMs: 10_000 });
    const controller = new AbortController();

    const result = provider.complete({ ...input, signal: controller.signal });
    controller.abort();

    await expect(result).rejects.toBeInstanceOf(ProviderAbortedError);
  });
});
