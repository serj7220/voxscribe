import { describe, expect, it, vi } from 'vitest';

import { UpstreamError } from '../providers/errors';
import type { LlmInput, LlmProvider } from '../providers/llm';
import { createFakeLlmProvider, type FakeLlmOptions } from '../providers/llm/fake';
import { translateText } from './translate';

/** Pulls the chunk out of the `<transcript>` block of a translate prompt. */
function transcriptOf({ prompt }: LlmInput): string {
  return /<transcript>\n([\s\S]*)\n<\/transcript>/.exec(prompt)?.[1] ?? '';
}

function contextOf({ prompt }: LlmInput): string | undefined {
  return /<previous_context>\n([\s\S]*)\n<\/previous_context>/.exec(prompt)?.[1];
}

/** A fake that "translates" by upper-casing the chunk, and records every call. */
function createSpyProvider(options: FakeLlmOptions = {}) {
  const fake = createFakeLlmProvider({
    transform: (input) => transcriptOf(input).toUpperCase(),
    ...options,
  });
  const complete = vi.fn<LlmProvider['complete']>((input) => fake.complete(input));
  return { provider: { model: fake.model, complete }, complete };
}

const SENTENCES = ['First one.', 'Second one.', 'Third one.', 'Fourth one.'];
const TEXT = SENTENCES.join(' ');
const input = { text: TEXT, sourceLang: 'en', targetLang: 'ru' } as const;
// 12 characters fit one sentence per chunk.
const deps = { maxOutputTokens: 1000, chunkChars: 12, concurrency: 2 };

describe('translateText', () => {
  it('translates one chunk per sentence and joins them in order', async () => {
    const { provider, complete } = createSpyProvider();

    const result = await translateText(input, { llmProvider: provider, ...deps });

    expect(complete.mock.calls.map(([call]) => transcriptOf(call))).toEqual(SENTENCES);
    expect(result).toMatchObject({
      text: 'FIRST ONE. SECOND ONE. THIRD ONE. FOURTH ONE.',
      promptVersion: 'translate@1',
      llmCalls: 4,
    });
  });

  it('keeps the original order when chunks finish out of order', async () => {
    // Earlier chunks are slower, so they finish last.
    const { provider } = createSpyProvider({
      delayMs: (call) => (SENTENCES.length - SENTENCES.indexOf(transcriptOf(call))) * 10,
    });

    const result = await translateText(input, { llmProvider: provider, ...deps });

    expect(result.text).toBe('FIRST ONE. SECOND ONE. THIRD ONE. FOURTH ONE.');
  });

  it('never runs more calls at once than the concurrency limit', async () => {
    let running = 0;
    let maxRunning = 0;
    const fake = createFakeLlmProvider({ delayMs: 10 });
    const provider: LlmProvider = {
      model: 'fake',
      async complete(call) {
        running++;
        maxRunning = Math.max(maxRunning, running);
        try {
          return await fake.complete(call);
        } finally {
          running--;
        }
      },
    };

    await translateText(input, { llmProvider: provider, ...deps, concurrency: 3 });

    expect(maxRunning).toBe(3);
  });

  it('passes the tail of the previous source chunk as context', async () => {
    const { provider, complete } = createSpyProvider();

    await translateText(input, { llmProvider: provider, ...deps });

    expect(complete.mock.calls.map(([call]) => contextOf(call))).toEqual([
      undefined,
      'First one.',
      'Second one.',
      'Third one.',
    ]);
  });

  it('sums the usage across calls', async () => {
    const usage = { inputTokens: 10, outputTokens: 3 };
    const complete = vi.fn<LlmProvider['complete']>((call) =>
      Promise.resolve({ text: transcriptOf(call), usage, stopReason: 'end_turn' }),
    );

    const result = await translateText(input, { llmProvider: { model: 'x', complete }, ...deps });

    expect(result.usage).toEqual({ inputTokens: 40, outputTokens: 12 });
  });

  it('fails the whole translation when one chunk fails', async () => {
    const failure = new UpstreamError('fake', 'chunk failed');
    const complete = vi.fn<LlmProvider['complete']>((call) =>
      transcriptOf(call) === 'Second one.'
        ? Promise.reject(failure)
        : Promise.resolve({
            text: 'ok',
            usage: { inputTokens: 1, outputTokens: 1 },
            stopReason: 'end_turn',
          }),
    );

    await expect(
      translateText(input, { llmProvider: { model: 'x', complete }, ...deps }),
    ).rejects.toBe(failure);
  });

  it('passes the output limit and an abort signal to every call', async () => {
    const { provider, complete } = createSpyProvider();

    await translateText(input, { llmProvider: provider, ...deps });

    for (const [call] of complete.mock.calls) {
      expect(call.maxTokens).toBe(1000);
      expect(call.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('reports progress from 0 to the number of chunks, even when they finish out of order', async () => {
    const { provider } = createSpyProvider({
      delayMs: (call) => (SENTENCES.length - SENTENCES.indexOf(transcriptOf(call))) * 10,
    });
    const onProgress = vi.fn();

    await translateText({ ...input, onProgress }, { llmProvider: provider, ...deps });

    expect(onProgress.mock.calls).toEqual([
      [0, 4],
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 4],
    ]);
  });

  it('makes no call and reports no progress for an empty transcript', async () => {
    const { provider, complete } = createSpyProvider();
    const onProgress = vi.fn();

    const result = await translateText(
      { ...input, text: '', onProgress },
      { llmProvider: provider, ...deps },
    );

    expect(complete).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalled();
    expect(result).toMatchObject({ text: '', llmCalls: 0 });
  });
});
