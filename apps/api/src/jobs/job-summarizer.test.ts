import type { TranscribeResponse } from '@voxscribe/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HttpError } from '../lib/http-error';
import { ProviderAbortedError, UpstreamError } from '../providers/errors';
import type { LlmInput, LlmProvider } from '../providers/llm';
import { createJobStore, type JobStore } from './job-store';
import { createJobSummarizer, type JobSummarizer } from './job-summarizer';

const transcriptResult: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'We agreed to decide on Friday.',
  models: { transcription: 'fake' },
  processingMs: 5,
};

const translationResult: TranscribeResponse = {
  mode: 'translation',
  sourceLang: 'en',
  targetLang: 'ru',
  transcript: 'We agreed to decide on Friday.',
  output: 'Мы договорились решить в пятницу.',
  models: { transcription: 'fake', llm: 'fake' },
  usage: { llmInputTokens: 10, llmOutputTokens: 10 },
  processingMs: 5,
};

interface PendingCall {
  input: LlmInput;
  resolve: (text: string) => void;
  reject: (error: Error) => void;
}

/** An LLM whose calls finish only when the test says so — to have requests overlap. */
function createControlledLlm(): { provider: LlmProvider; calls: PendingCall[] } {
  const calls: PendingCall[] = [];
  const provider: LlmProvider = {
    model: 'fake-llm',
    complete: (input) =>
      new Promise((resolve, reject) => {
        input.signal?.addEventListener('abort', () => {
          reject(new ProviderAbortedError('LLM call aborted'));
        });
        calls.push({
          input,
          resolve: (text) => {
            resolve({
              text,
              usage: { inputTokens: 100, outputTokens: 20 },
              stopReason: 'end_turn',
            });
          },
          reject,
        });
      }),
  };
  return { provider, calls };
}

let store: JobStore;
let llm: ReturnType<typeof createControlledLlm>;
let summarizer: JobSummarizer;

beforeEach(() => {
  store = createJobStore({ ttlMs: 60_000 });
  llm = createControlledLlm();
  summarizer = createJobSummarizer({ store, llmProvider: llm.provider, maxOutputTokens: 500 });
});

afterEach(() => {
  store.dispose();
});

function addCompletedJob(result: TranscribeResponse = transcriptResult): string {
  const { id } = store.create();
  store.setStage(id, 'transcribing');
  store.complete(id, result);
  return id;
}

const noAbort = () => new AbortController().signal;

/** Lets the summarizer reach the provider before the test looks at the calls. */
async function waitForCalls(count: number) {
  for (let i = 0; i < 10 && llm.calls.length < count; i++) {
    await Promise.resolve();
  }
  expect(llm.calls).toHaveLength(count);
}

describe('createJobSummarizer', () => {
  it('leaves the language to the LLM when the transcript is too short to tell, and keeps the summary', async () => {
    const id = addCompletedJob();

    const pending = summarizer.summarize(id, noAbort());
    await waitForCalls(1);
    llm.calls[0]?.resolve('  Decision on Friday.  ');
    const outcome = await pending;

    expect(llm.calls[0]?.input.prompt).not.toContain('Target language');
    expect(llm.calls[0]?.input.prompt).toContain('We agreed to decide on Friday.');
    expect(outcome).toMatchObject({
      from: 'llm',
      stats: { promptVersion: 'summarize@2', llmCalls: 1 },
      response: {
        lang: 'auto',
        summary: 'Decision on Friday.',
        model: 'fake-llm',
        usage: { llmInputTokens: 100, llmOutputTokens: 20 },
      },
    });
    expect(store.get(id)?.summary).toEqual(outcome.response);
  });

  it('names the detected language of an `auto` transcript instead of leaving it to the LLM', async () => {
    const text =
      'At seven in the morning, Brian and Kawak get on the motorcycle. Kawak is not very happy, he does not know anything about motorcycles. The Indians watch them from the trees.';
    const id = addCompletedJob({ ...transcriptResult, transcript: text });

    const pending = summarizer.summarize(id, noAbort());
    await waitForCalls(1);
    llm.calls[0]?.resolve('A ride through the jungle.');

    expect((await pending).response.lang).toBe('en');
    expect(llm.calls[0]?.input.prompt).toContain('Target language: English (English).');
  });

  it('summarizes a transcript in the language chosen for the recording', async () => {
    const id = addCompletedJob({ ...transcriptResult, sourceLang: 'de' });

    const pending = summarizer.summarize(id, noAbort());
    await waitForCalls(1);
    llm.calls[0]?.resolve('Entscheidung am Freitag.');

    expect((await pending).response.lang).toBe('de');
    expect(llm.calls[0]?.input.prompt).toContain('Target language: German (Deutsch).');
  });

  it('summarizes the original transcript of a translation in the target language', async () => {
    const id = addCompletedJob(translationResult);

    const pending = summarizer.summarize(id, noAbort());
    await waitForCalls(1);
    llm.calls[0]?.resolve('Решение в пятницу.');

    expect((await pending).response.lang).toBe('ru');
    expect(llm.calls[0]?.input.prompt).toContain('Target language: Russian (Русский).');
    expect(llm.calls[0]?.input.prompt).toContain('We agreed to decide on Friday.');
    expect(llm.calls[0]?.input.prompt).not.toContain('Мы договорились');
  });

  it('answers a repeated request from the job, without a new call', async () => {
    const id = addCompletedJob();
    const first = summarizer.summarize(id, noAbort());
    await waitForCalls(1);
    llm.calls[0]?.resolve('Decision on Friday.');
    const { response } = await first;

    const again = await summarizer.summarize(id, noAbort());

    expect(again).toEqual({ response, from: 'store' });
    expect(llm.calls).toHaveLength(1);
  });

  it('lets requests that overlap share one call', async () => {
    const id = addCompletedJob();

    const first = summarizer.summarize(id, noAbort());
    const second = summarizer.summarize(id, noAbort());
    await waitForCalls(1);
    llm.calls[0]?.resolve('Decision on Friday.');

    expect((await first).from).toBe('llm');
    expect(await second).toMatchObject({
      from: 'in-flight',
      response: { summary: 'Decision on Friday.' },
    });
    expect((await second).stats).toBeUndefined();
    expect(llm.calls).toHaveLength(1);
  });

  it('keeps the call going while another request still waits for it', async () => {
    const id = addCompletedJob();
    const leaving = new AbortController();

    const first = summarizer.summarize(id, leaving.signal);
    const second = summarizer.summarize(id, noAbort());
    await waitForCalls(1);
    leaving.abort();
    await expect(first).rejects.toThrow();
    llm.calls[0]?.resolve('Decision on Friday.');

    expect((await second).response.summary).toBe('Decision on Friday.');
    expect(llm.calls[0]?.input.signal?.aborted).toBe(false);
  });

  it('aborts the call when the last client goes away, keeps nothing and retries next time', async () => {
    const id = addCompletedJob();
    const leaving = new AbortController();

    const first = summarizer.summarize(id, leaving.signal);
    await waitForCalls(1);
    leaving.abort();

    await expect(first).rejects.toThrow();
    expect(llm.calls[0]?.input.signal?.aborted).toBe(true);
    expect(store.get(id)).not.toHaveProperty('summary');

    void summarizer.summarize(id, noAbort());
    await waitForCalls(2);
  });

  it('keeps nothing when the provider fails, so the next request tries again', async () => {
    const id = addCompletedJob();

    const first = summarizer.summarize(id, noAbort());
    await waitForCalls(1);
    llm.calls[0]?.reject(new UpstreamError('fake', 'Simulated upstream failure'));

    await expect(first).rejects.toBeInstanceOf(UpstreamError);
    expect(store.get(id)).not.toHaveProperty('summary');

    void summarizer.summarize(id, noAbort());
    await waitForCalls(2);
  });

  it('makes no call for a recording without speech', async () => {
    const id = addCompletedJob({ ...transcriptResult, transcript: '' });

    const outcome = await summarizer.summarize(id, noAbort());

    expect(outcome).toMatchObject({
      from: 'llm',
      response: { summary: '' },
      stats: { llmCalls: 0 },
    });
    expect(llm.calls).toHaveLength(0);
  });

  it('still answers when the job expires during the call', async () => {
    const id = addCompletedJob();

    const pending = summarizer.summarize(id, noAbort());
    await waitForCalls(1);
    store.dispose();
    llm.calls[0]?.resolve('Decision on Friday.');

    expect((await pending).response.summary).toBe('Decision on Friday.');
  });

  it('refuses an unknown job with JOB_NOT_FOUND', async () => {
    await expect(summarizer.summarize('missing', noAbort())).rejects.toMatchObject({
      status: 404,
      code: 'JOB_NOT_FOUND',
    });
  });

  it('refuses a job that is still running with SUMMARY_NOT_AVAILABLE', async () => {
    const { id } = store.create();
    store.setStage(id, 'transcribing');

    const error: unknown = await summarizer.summarize(id, noAbort()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 409, code: 'SUMMARY_NOT_AVAILABLE' });
  });

  it('refuses a result that already is a summary', async () => {
    const id = addCompletedJob({ ...translationResult, mode: 'summary' });

    await expect(summarizer.summarize(id, noAbort())).rejects.toMatchObject({
      status: 409,
      code: 'SUMMARY_NOT_AVAILABLE',
    });
    expect(llm.calls).toHaveLength(0);
  });
});
