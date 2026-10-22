import { describe, expect, it } from 'vitest';

import { getSummarySource, SummaryResponseSchema } from './summary';
import type { TranscribeResponse } from './transcribe';

const llmFields = {
  transcript: 'Hello, world.',
  output: 'Привет, мир.',
  models: { transcription: 'fake', llm: 'fake' },
  usage: { llmInputTokens: 10, llmOutputTokens: 5 },
  processingMs: 20,
};

describe('getSummarySource', () => {
  it('summarizes a transcript in the chosen source language', () => {
    const result: TranscribeResponse = {
      mode: 'transcript',
      sourceLang: 'de',
      transcript: 'Hallo, Welt.',
      models: { transcription: 'fake' },
      processingMs: 20,
    };

    expect(getSummarySource(result)).toEqual({ text: 'Hallo, Welt.', lang: 'de' });
  });

  it('keeps `auto` for a transcript of an unknown language', () => {
    const result: TranscribeResponse = {
      mode: 'transcript',
      sourceLang: 'auto',
      transcript: 'Hello, world.',
      models: { transcription: 'fake' },
      processingMs: 20,
    };

    expect(getSummarySource(result)).toEqual({ text: 'Hello, world.', lang: 'auto' });
  });

  it('summarizes the original transcript of a translation in the target language', () => {
    const result: TranscribeResponse = {
      mode: 'translation',
      sourceLang: 'en',
      targetLang: 'ru',
      ...llmFields,
    };

    expect(getSummarySource(result)).toEqual({ text: 'Hello, world.', lang: 'ru' });
  });

  it('has nothing to summarize for a summary', () => {
    const result: TranscribeResponse = {
      mode: 'summary',
      sourceLang: 'en',
      targetLang: 'ru',
      ...llmFields,
    };

    expect(getSummarySource(result)).toBeUndefined();
  });
});

describe('SummaryResponseSchema', () => {
  const response = {
    lang: 'ru',
    summary: 'Приветствие.',
    model: 'claude-sonnet-5',
    usage: { llmInputTokens: 120, llmOutputTokens: 30 },
    processingMs: 3200,
  };

  it('accepts a summary in a given language', () => {
    expect(SummaryResponseSchema.parse(response)).toEqual(response);
  });

  it('accepts a summary in the language of the recording', () => {
    expect(SummaryResponseSchema.parse({ ...response, lang: 'auto' }).lang).toBe('auto');
  });

  it('accepts an empty summary of a recording without speech', () => {
    const empty = { ...response, summary: '', usage: { llmInputTokens: 0, llmOutputTokens: 0 } };
    expect(SummaryResponseSchema.parse(empty)).toEqual(empty);
  });

  it('rejects an unsupported language', () => {
    expect(SummaryResponseSchema.safeParse({ ...response, lang: 'xx' }).success).toBe(false);
  });
});
