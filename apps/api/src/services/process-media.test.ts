import type { TranscribeOptions } from '@voxscribe/shared';
import { describe, expect, it, vi } from 'vitest';

import type { LlmProvider } from '../providers/llm';
import { createFakeLlmProvider } from '../providers/llm/fake';
import type { TranscriptionProvider } from '../providers/transcription';
import { createFakeTranscriptionProvider } from '../providers/transcription/fake';
import { processMedia } from './process-media';

const audio = [{ buffer: Buffer.from('audio'), fileName: 'talk.mp3', mimeType: 'audio/mpeg' }];

function setup() {
  const fakeTranscription = createFakeTranscriptionProvider({ text: 'Hello there.' });
  const transcribe = vi.fn<TranscriptionProvider['transcribe']>((input) =>
    fakeTranscription.transcribe(input),
  );
  const fakeLlm = createFakeLlmProvider({ transform: () => 'Привет.' });
  const complete = vi.fn<LlmProvider['complete']>((input) => fakeLlm.complete(input));

  const run = (options: TranscribeOptions, signal?: AbortSignal) =>
    processMedia(
      { audio, options, ...(signal && { signal }) },
      {
        transcriptionProvider: { model: 'fake-stt', transcribe },
        llmProvider: { model: 'fake-llm', complete },
        llm: { maxOutputTokens: 1000, chunkChars: 12_000, concurrency: 3 },
      },
    );

  return { run, transcribe, complete };
}

describe('processMedia', () => {
  it('transcript mode makes no LLM call', async () => {
    const { run, complete } = setup();

    const { response, stats } = await run({ sourceLang: 'auto', mode: 'transcript' });

    expect(complete).not.toHaveBeenCalled();
    expect(response).toEqual({
      mode: 'transcript',
      sourceLang: 'auto',
      transcript: 'Hello there.',
      models: { transcription: 'fake-stt' },
      processingMs: expect.any(Number) as unknown,
    });
    expect(stats).toEqual({ transcriptionCalls: 1, llmCalls: 0 });
  });

  it('translation returns the output, both models and usage', async () => {
    const { run, complete } = setup();

    const { response, stats } = await run({
      sourceLang: 'en',
      mode: 'translation',
      targetLang: 'ru',
    });

    expect(complete).toHaveBeenCalledOnce();
    expect(response).toMatchObject({
      mode: 'translation',
      sourceLang: 'en',
      targetLang: 'ru',
      transcript: 'Hello there.',
      output: 'Привет.',
      models: { transcription: 'fake-stt', llm: 'fake-llm' },
      usage: { llmInputTokens: expect.any(Number) as unknown, llmOutputTokens: 2 },
    });
    expect(stats).toEqual({ promptVersion: 'translate@1', transcriptionCalls: 1, llmCalls: 1 });
  });

  it('summary uses the summary prompt', async () => {
    const { run, complete } = setup();

    const { response, stats } = await run({
      sourceLang: 'auto',
      mode: 'summary',
      targetLang: 'ru',
    });

    expect(complete.mock.calls[0]?.[0].system).toMatch(/summarize/i);
    expect(response).toMatchObject({ mode: 'summary', output: 'Привет.' });
    expect(stats).toEqual({ promptVersion: 'summarize@1', transcriptionCalls: 1, llmCalls: 1 });
  });

  it('forwards an explicit source language to transcription', async () => {
    const { run, transcribe } = setup();

    await run({ sourceLang: 'de', mode: 'transcript' });

    expect(transcribe.mock.calls[0]?.[0]).toMatchObject({ language: 'de' });
  });

  it('sends no language for auto', async () => {
    const { run, transcribe } = setup();

    await run({ sourceLang: 'auto', mode: 'transcript' });

    expect(transcribe.mock.calls[0]?.[0]).not.toHaveProperty('language');
  });

  it.each([
    ['transcript', ['transcribing']],
    ['translation', ['transcribing', 'translating']],
    ['summary', ['transcribing', 'summarizing']],
  ] as const)('reports the stages of %s mode', async (mode, stages) => {
    const { transcribe, complete } = setup();
    const onStage = vi.fn<(stage: string) => void>();

    await processMedia(
      {
        audio,
        options:
          mode === 'transcript'
            ? { sourceLang: 'en', mode }
            : { sourceLang: 'en', mode, targetLang: 'ru' },
        onStage,
      },
      {
        transcriptionProvider: { model: 'fake-stt', transcribe },
        llmProvider: { model: 'fake-llm', complete },
        llm: { maxOutputTokens: 1000, chunkChars: 12_000, concurrency: 3 },
      },
    );

    expect(onStage.mock.calls.map(([stage]) => stage)).toEqual(stages);
  });

  it('reports translation progress per chunk', async () => {
    const { transcribe, complete } = setup();
    const onProgress = vi.fn();

    await processMedia(
      { audio, options: { sourceLang: 'en', mode: 'translation', targetLang: 'ru' }, onProgress },
      {
        // "Hello there." is one 12-character sentence: 6 characters per chunk split it between words.
        transcriptionProvider: { model: 'fake-stt', transcribe },
        llmProvider: { model: 'fake-llm', complete },
        llm: { maxOutputTokens: 1000, chunkChars: 6, concurrency: 1 },
      },
    );

    expect(onProgress.mock.calls).toEqual([
      [{ done: 0, total: 2 }],
      [{ done: 1, total: 2 }],
      [{ done: 2, total: 2 }],
    ]);
  });

  it('transcribes every segment and joins the texts', async () => {
    const { transcribe, complete } = setup();
    const onProgress = vi.fn();

    const { response, stats } = await processMedia(
      {
        audio: [...audio, ...audio],
        options: { sourceLang: 'en', mode: 'transcript' },
        onProgress,
      },
      {
        transcriptionProvider: { model: 'fake-stt', transcribe },
        llmProvider: { model: 'fake-llm', complete },
        llm: { maxOutputTokens: 1000, chunkChars: 12_000, concurrency: 3 },
      },
    );

    expect(response).toMatchObject({ transcript: 'Hello there. Hello there.' });
    expect(stats).toEqual({ transcriptionCalls: 2, llmCalls: 0 });
    expect(onProgress.mock.calls).toEqual([
      [{ done: 0, total: 2 }],
      [{ done: 1, total: 2 }],
      [{ done: 2, total: 2 }],
    ]);
  });

  it('passes the abort signal to transcription and the LLM', async () => {
    const { run, transcribe, complete } = setup();
    const { signal } = new AbortController();

    await run({ sourceLang: 'auto', mode: 'summary', targetLang: 'en' }, signal);

    expect(transcribe.mock.calls[0]?.[0].signal).toBe(signal);
    expect(complete.mock.calls[0]?.[0].signal).toBe(signal);
  });
});
