import { describe, expect, it, vi } from 'vitest';

import type { LlmProvider } from '../providers/llm';
import { createFakeLlmProvider } from '../providers/llm/fake';
import { summarizeText } from './summarize';

function createSpyProvider() {
  const fake = createFakeLlmProvider({ transform: () => '  The gist.\n- Point one.  ' });
  const complete = vi.fn<LlmProvider['complete']>((input) => fake.complete(input));
  return { provider: { model: fake.model, complete }, complete };
}

// A long transcript still goes into a single call.
const TEXT = 'We discussed the budget. '.repeat(1000);

describe('summarizeText', () => {
  it('makes exactly one LLM call over the whole transcript', async () => {
    const { provider, complete } = createSpyProvider();

    const result = await summarizeText(
      { text: TEXT, targetLang: 'ru' },
      { llmProvider: provider, maxOutputTokens: 500 },
    );

    expect(complete).toHaveBeenCalledOnce();
    expect(complete.mock.calls[0]?.[0].prompt).toContain(TEXT.trim());
    expect(complete.mock.calls[0]?.[0].maxTokens).toBe(500);
    expect(result).toMatchObject({
      text: 'The gist.\n- Point one.',
      promptVersion: 'summarize@2',
      llmCalls: 1,
    });
  });

  it('puts the target language into the prompt', async () => {
    const { provider, complete } = createSpyProvider();

    await summarizeText(
      { text: 'Hi.', targetLang: 'de' },
      { llmProvider: provider, maxOutputTokens: 500 },
    );

    expect(complete.mock.calls[0]?.[0].prompt).toContain('Target language: German (Deutsch).');
  });

  it('without a target language, uses the variant for the language of the transcript', async () => {
    const { provider, complete } = createSpyProvider();

    await summarizeText({ text: 'Hi.' }, { llmProvider: provider, maxOutputTokens: 500 });

    const input = complete.mock.calls[0]?.[0];
    expect(input?.prompt).not.toContain('Target language');
    expect(input?.system).toContain('in the language of the transcript');
  });

  it('forwards the abort signal', async () => {
    const { provider, complete } = createSpyProvider();
    const { signal } = new AbortController();

    await summarizeText(
      { text: 'Hi.', targetLang: 'de', signal },
      { llmProvider: provider, maxOutputTokens: 500 },
    );

    expect(complete.mock.calls[0]?.[0].signal).toBe(signal);
  });

  it('makes no call for an empty transcript', async () => {
    const { provider, complete } = createSpyProvider();

    const result = await summarizeText(
      { text: ' ', targetLang: 'en' },
      { llmProvider: provider, maxOutputTokens: 500 },
    );

    expect(complete).not.toHaveBeenCalled();
    expect(result).toMatchObject({ text: '', llmCalls: 0 });
  });
});
