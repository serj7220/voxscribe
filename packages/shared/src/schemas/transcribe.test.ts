import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { TranscribeOptionsSchema, TranscribeResponseSchema } from './transcribe';

describe('TranscribeOptionsSchema', () => {
  it('applies the defaults to an empty body', () => {
    expect(TranscribeOptionsSchema.parse({})).toEqual({ sourceLang: 'auto', mode: 'transcript' });
  });

  it('accepts a translation with explicit languages', () => {
    const options = { sourceLang: 'en', mode: 'translation', targetLang: 'ru' };
    expect(TranscribeOptionsSchema.parse(options)).toEqual(options);
  });

  it('accepts a translation from auto', () => {
    const options = { sourceLang: 'auto', mode: 'translation', targetLang: 'en' };
    expect(TranscribeOptionsSchema.parse(options)).toEqual(options);
  });

  it('accepts a summary in the source language', () => {
    // Summarizing English audio in English is a valid request, unlike translating it.
    const options = { sourceLang: 'en', mode: 'summary', targetLang: 'en' };
    expect(TranscribeOptionsSchema.parse(options)).toEqual(options);
  });

  it('strips the target language in transcript mode', () => {
    expect(
      TranscribeOptionsSchema.parse({ sourceLang: 'de', mode: 'transcript', targetLang: 'ru' }),
    ).toEqual({ sourceLang: 'de', mode: 'transcript' });
  });

  it.each(['translation', 'summary'])('requires a target language for %s', (mode) => {
    const result = TranscribeOptionsSchema.safeParse({ mode });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['targetLang'], message: 'Choose a target language.' }),
    ]);
  });

  it('rejects a translation into the source language', () => {
    const result = TranscribeOptionsSchema.safeParse({
      sourceLang: 'ru',
      mode: 'translation',
      targetLang: 'ru',
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['targetLang'],
        message: expect.stringMatching(/nothing to translate/) as unknown,
      }),
    ]);
  });

  describe('extended with more fields (as the web form does)', () => {
    const Extended = TranscribeOptionsSchema.extend({ note: z.string() });

    it('keeps the cross-field rules', () => {
      expect(Extended.safeParse({ note: 'x', mode: 'translation' }).success).toBe(false);
    });

    it('keeps the new keys when stripping the target language', () => {
      expect(Extended.parse({ note: 'x', mode: 'transcript', targetLang: 'ru' })).toEqual({
        note: 'x',
        sourceLang: 'auto',
        mode: 'transcript',
      });
    });
  });

  it.each([
    ['an unknown source language', { sourceLang: 'xx' }],
    ['an unknown mode', { mode: 'translate' }],
    ['"auto" as the target language', { mode: 'summary', targetLang: 'auto' }],
  ])('rejects %s', (_case, options) => {
    expect(TranscribeOptionsSchema.safeParse(options).success).toBe(false);
  });
});

describe('TranscribeResponseSchema', () => {
  const transcript = {
    mode: 'transcript',
    sourceLang: 'auto',
    transcript: 'Hello, world.',
    models: { transcription: 'gpt-4o-transcribe' },
    processingMs: 1234,
  };

  const translation = {
    mode: 'translation',
    sourceLang: 'en',
    targetLang: 'de',
    transcript: 'Hello, world.',
    output: 'Hallo, Welt.',
    models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet' },
    usage: { llmInputTokens: 120, llmOutputTokens: 40 },
    processingMs: 2345,
  };

  it('accepts a transcript response without output', () => {
    expect(TranscribeResponseSchema.parse(transcript)).toEqual(transcript);
  });

  it('accepts an empty transcript', () => {
    expect(TranscribeResponseSchema.parse({ ...transcript, transcript: '' })).toMatchObject({
      transcript: '',
    });
  });

  it.each(['translation', 'summary'])('accepts a %s response with output', (mode) => {
    expect(TranscribeResponseSchema.parse({ ...translation, mode })).toEqual({
      ...translation,
      mode,
    });
  });

  it('drops LLM fields from a transcript response', () => {
    const parsed = TranscribeResponseSchema.parse({ ...translation, mode: 'transcript' });

    expect(parsed).not.toHaveProperty('output');
    expect(parsed).not.toHaveProperty('targetLang');
    expect(parsed).not.toHaveProperty('usage');
    expect(parsed.models).toEqual({ transcription: 'gpt-4o-transcribe' });
  });

  it.each([
    ['a missing output', { output: undefined }],
    ['a missing target language', { targetLang: undefined }],
    ['a missing LLM model', { models: { transcription: 'gpt-4o-transcribe' } }],
    ['missing usage', { usage: undefined }],
    ['fractional token counts', { usage: { llmInputTokens: 1.5, llmOutputTokens: 0 } }],
    ['an unknown mode', { mode: 'translate' }],
  ])('rejects an LLM response with %s', (_case, override) => {
    expect(TranscribeResponseSchema.safeParse({ ...translation, ...override }).success).toBe(false);
  });

  it.each([
    ['an empty model', { models: { transcription: '' } }],
    ['negative processing time', { processingMs: -1 }],
    ['fractional processing time', { processingMs: 12.5 }],
    ['a non-string transcript', { transcript: null }],
  ])('rejects a transcript response with %s', (_case, override) => {
    expect(TranscribeResponseSchema.safeParse({ ...transcript, ...override }).success).toBe(false);
  });
});
