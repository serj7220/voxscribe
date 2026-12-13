import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { type JobEvent, JobEventSchema, type TranscribeOptions } from '@voxscribe/shared';
import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '../lib/http-error';
import type { MediaTools } from '../media/ffmpeg';
import { createTempDir } from '../media/temp-files';
import type { LlmProvider } from '../providers/llm';
import { createFakeLlmProvider } from '../providers/llm/fake';
import type { TranscriptionProvider } from '../providers/transcription';
import {
  createFakeTranscriptionProvider,
  type FakeTranscriptionOptions,
} from '../providers/transcription/fake';
import { createJobPipeline } from './job-pipeline';
import { createJobRunner, type JobRunnerOptions } from './job-runner';
import { createJobStore, type JobStore } from './job-store';
import type { JobContext, JobInput, JobOutput, JobPipeline } from './types';

const exists = (target: string) =>
  access(target).then(
    () => true,
    () => false,
  );

/** Lets queued microtasks and I/O callbacks run. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

const transcript: TranscribeOptions = { sourceLang: 'auto', mode: 'transcript' };

let baseDir: string;
let store: JobStore;
let logLines: Record<string, unknown>[];

beforeEach(async () => {
  baseDir = await mkdtemp(path.join(tmpdir(), 'voxscribe-jobs-test-'));
  store = createJobStore({ ttlMs: 60_000 });
  logLines = [];
});

afterEach(async () => {
  store.dispose();
  await rm(baseDir, { recursive: true, force: true });
});

/** A temp dir with a small "mp3" in it, as the route will leave it after the upload. */
async function createInput(options: TranscribeOptions = transcript): Promise<JobInput> {
  const tempDir = await createTempDir({ baseDir });
  const uploadPath = path.join(tempDir, 'upload');
  await writeFile(uploadPath, 'fake audio');
  return {
    tempDir,
    file: {
      path: uploadPath,
      originalName: 'secret-name.mp3',
      mimeType: 'audio/mpeg',
      sizeBytes: 10,
    },
    options,
    requestId: 'req-1',
  };
}

function createRunner(options: Partial<JobRunnerOptions> & Pick<JobRunnerOptions, 'pipeline'>) {
  const logger = pino(
    { level: 'debug' },
    {
      write: (line: string) => {
        logLines.push(JSON.parse(line) as Record<string, unknown>);
      },
    },
  );
  return createJobRunner({ store, maxConcurrentJobs: 2, maxQueuedJobs: 10, logger, ...options });
}

/** Collects the job's events until (and including) the final one. */
function collectEvents(id: string): Promise<JobEvent[]> {
  return new Promise((resolve) => {
    const events: JobEvent[] = [];
    store.subscribe(id, (event) => {
      events.push(event);
      if (event.type === 'completed' || event.type === 'failed' || event.type === 'cancelled') {
        resolve(events);
      }
    });
  });
}

/** The real pipeline with fake providers; without `mediaTools` small audio goes as is. */
function createRealPipeline({
  transcription,
  mediaTools,
}: { transcription?: FakeTranscriptionOptions; mediaTools?: MediaTools } = {}) {
  const fakeTranscription = createFakeTranscriptionProvider({
    text: 'One. Two. Three.',
    ...transcription,
  });
  const transcribe = vi.fn<TranscriptionProvider['transcribe']>((input) =>
    fakeTranscription.transcribe(input),
  );
  const fakeLlm = createFakeLlmProvider({ transform: () => 'Eins.' });
  const complete = vi.fn<LlmProvider['complete']>((input) => fakeLlm.complete(input));
  const pipeline = createJobPipeline({
    mediaTools,
    maxSegmentSec: 600,
    transcriptionProvider: { model: 'fake-stt', transcribe },
    llmProvider: { model: 'fake-llm', complete },
    // 5 characters per chunk: every sentence of the transcript is its own chunk.
    llm: { maxOutputTokens: 1000, chunkChars: 5, concurrency: 1 },
  });
  return { pipeline, transcribe, complete };
}

/**
 * A pipeline the test finishes by hand. Rejects on abort, like the real one, and counts how
 * many runs are in flight at once.
 */
function createManualPipeline() {
  const runs: { input: JobInput; context: JobContext; resolve: (output: JobOutput) => void }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  const pipeline = vi.fn<JobPipeline>((input, context) =>
    new Promise<JobOutput>((resolve, reject) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      runs.push({ input, context, resolve });
      context.signal.addEventListener('abort', () => {
        reject(new Error('aborted'));
      });
    }).finally(() => {
      inFlight--;
    }),
  );

  const output: JobOutput = {
    response: {
      mode: 'transcript',
      sourceLang: 'auto',
      transcript: 'Hi.',
      models: { transcription: 'fake' },
      processingMs: 1,
    },
    stats: { transcriptionCalls: 1, llmCalls: 0, extracted: false, durationSec: 1 },
  };
  const finishRun = (index: number) => {
    const run = runs[index];
    if (!run) {
      throw new Error(`run ${index} has not started`);
    }
    run.context.onStage('transcribing');
    run.resolve(output);
  };

  return { pipeline, runs, finishRun, maxInFlight: () => maxInFlight };
}

describe('createJobRunner — lifecycle with the real pipeline', () => {
  it('emits the stages, the chunk progress and the result in order', async () => {
    const { pipeline } = createRealPipeline();
    const runner = createRunner({ pipeline });

    const id = runner.submit(
      await createInput({ sourceLang: 'en', mode: 'translation', targetLang: 'de' }),
    );
    const events = await collectEvents(id);

    expect(events.map((event) => JobEventSchema.parse(event).type)).toEqual([
      'stage',
      'stage',
      'progress',
      'progress',
      'progress',
      'progress',
      'completed',
    ]);
    expect(events.slice(0, 6)).toEqual([
      { type: 'stage', stage: 'transcribing' },
      { type: 'stage', stage: 'translating' },
      { type: 'progress', stage: 'translating', done: 0, total: 3 },
      { type: 'progress', stage: 'translating', done: 1, total: 3 },
      { type: 'progress', stage: 'translating', done: 2, total: 3 },
      { type: 'progress', stage: 'translating', done: 3, total: 3 },
    ]);
    expect(store.get(id)).toMatchObject({
      status: 'completed',
      result: { mode: 'translation', output: 'Eins. Eins. Eins.' },
    });
  });

  it('extracts the audio of a video on the server first', async () => {
    // Fake ffmpeg: "extracts" by writing a small file, every file is 2 minutes long.
    const mediaTools: MediaTools = {
      probeDuration: () => Promise.resolve(120),
      extractAudio: (_input, output) => writeFile(output, 'extracted audio'),
      splitAudio: () => Promise.reject(new Error('2 minutes need no split')),
      getVersions: () => Promise.resolve({ ffmpeg: 'fake', ffprobe: 'fake' }),
    };
    const { pipeline, transcribe } = createRealPipeline({ mediaTools });
    const runner = createRunner({ pipeline });
    const input = await createInput();

    const id = runner.submit({
      ...input,
      file: { ...input.file, originalName: 'talk.mp4', mimeType: 'video/mp4' },
    });
    const events = await collectEvents(id);

    expect(events.map((event) => (event.type === 'stage' ? event.stage : event.type))).toEqual([
      'extracting',
      'transcribing',
      'completed',
    ]);
    expect(transcribe.mock.calls[0]?.[0]).toMatchObject({
      fileName: 'audio.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('extracted audio'),
    });
    // The measured length is part of the result (the browser keeps it in its history).
    expect(events.at(-1)).toMatchObject({ type: 'completed', result: { durationSec: 120 } });
    expect(await exists(input.tempDir)).toBe(false);
  });

  it('splits a long recording and reports the transcribed segments', async () => {
    // Fake ffmpeg: the upload is a 25-minute mp3, "split" writes three segment files.
    const mediaTools: MediaTools = {
      probeDuration: () => Promise.resolve(1500),
      extractAudio: () => Promise.reject(new Error('an mp3 is split as is')),
      splitAudio: async (_input, outputDir) => {
        await mkdir(outputDir);
        const paths = [0, 1, 2].map((index) => path.join(outputDir, `segment-00${index}.mp3`));
        await Promise.all(paths.map((segment) => writeFile(segment, path.basename(segment))));
        return paths;
      },
      getVersions: () => Promise.resolve({ ffmpeg: 'fake', ffprobe: 'fake' }),
    };
    const { pipeline, transcribe } = createRealPipeline({ mediaTools });
    const runner = createRunner({ pipeline });
    const input = await createInput();

    const id = runner.submit(input);
    const events = await collectEvents(id);

    expect(events.slice(0, -1)).toEqual([
      { type: 'stage', stage: 'transcribing' },
      { type: 'progress', stage: 'transcribing', done: 0, total: 3 },
      { type: 'progress', stage: 'transcribing', done: 1, total: 3 },
      { type: 'progress', stage: 'transcribing', done: 2, total: 3 },
      { type: 'progress', stage: 'transcribing', done: 3, total: 3 },
    ]);
    expect(transcribe.mock.calls.map(([call]) => call.fileName)).toEqual([
      'segment-000.mp3',
      'segment-001.mp3',
      'segment-002.mp3',
    ]);
    expect(store.get(id)).toMatchObject({
      result: { transcript: 'One. Two. Three. One. Two. Three. One. Two. Three.' },
    });
    expect(logLines.find((entry) => entry['jobId'] === id)).toMatchObject({
      job: { transcriptionCalls: 3, durationSec: 1500 },
    });
    expect(await exists(input.tempDir)).toBe(false);
  });

  it('removes the temp dir before the final event on success', async () => {
    const { pipeline } = createRealPipeline();
    const runner = createRunner({ pipeline });
    const input = await createInput();

    const id = runner.submit(input);
    await collectEvents(id);

    expect(await exists(input.tempDir)).toBe(false);
  });

  it('fails with the mapped error, removes the temp dir and logs the error', async () => {
    const { pipeline } = createRealPipeline({ transcription: { fail: 'upstream' } });
    const runner = createRunner({ pipeline });
    const input = await createInput();

    const id = runner.submit(input);
    const events = await collectEvents(id);

    expect(events.at(-1)).toEqual({
      type: 'failed',
      error: {
        code: 'UPSTREAM_ERROR',
        message: 'The AI service failed to process the request. Please try again later.',
        requestId: 'req-1',
      },
    });
    expect(await exists(input.tempDir)).toBe(false);
    const line = logLines.find((entry) => entry['msg'] === 'Job failed');
    expect(line).toMatchObject({ level: 50, jobId: id, job: { errorCode: 'UPSTREAM_ERROR' } });
    expect(line).toHaveProperty('err');
  });

  it('cancels a running job: the provider sees the abort and the temp dir is removed', async () => {
    const { pipeline, transcribe } = createRealPipeline({ transcription: { delayMs: 60_000 } });
    const runner = createRunner({ pipeline });
    const input = await createInput();
    const id = runner.submit(input);
    const events = collectEvents(id);
    await vi.waitFor(() => {
      expect(transcribe).toHaveBeenCalledOnce();
    });

    await expect(runner.cancel(id)).resolves.toBe(true);

    expect(transcribe.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    expect(await events).toEqual([{ type: 'stage', stage: 'transcribing' }, { type: 'cancelled' }]);
    expect(store.get(id)).toMatchObject({
      status: 'cancelled',
      stage: 'transcribing',
      error: { code: 'JOB_CANCELLED' },
    });
    expect(await exists(input.tempDir)).toBe(false);
  });

  it('writes one log line per job without the file name or the text', async () => {
    const { pipeline } = createRealPipeline();
    const runner = createRunner({ pipeline });

    const id = runner.submit(await createInput());
    await collectEvents(id);

    const jobLines = logLines.filter((entry) => entry['jobId'] === id);
    expect(jobLines).toHaveLength(1);
    expect(jobLines[0]).toMatchObject({
      msg: 'Job completed',
      requestId: 'req-1',
      job: {
        status: 'completed',
        mode: 'transcript',
        sizeBytes: 10,
        extracted: false,
        llmCalls: 0,
        models: { transcription: 'fake-stt' },
      },
    });
    const logged = JSON.stringify(jobLines);
    expect(logged).not.toContain('secret-name');
    expect(logged).not.toContain('One. Two.');
  });
});

describe('createJobRunner — queue and concurrency', () => {
  it('never runs more jobs than the limit and starts the next one when a slot frees up', async () => {
    const { pipeline, finishRun, maxInFlight } = createManualPipeline();
    const runner = createRunner({ pipeline, maxConcurrentJobs: 2 });

    const ids = await Promise.all([1, 2, 3, 4].map(async () => runner.submit(await createInput())));
    await tick();

    expect(pipeline).toHaveBeenCalledTimes(2);
    expect(runner.stats()).toEqual({ running: 2, queued: 2 });
    expect(store.get(ids[2] ?? '')).toMatchObject({ status: 'pending', stage: 'queued' });

    finishRun(0);
    await vi.waitFor(() => {
      expect(pipeline).toHaveBeenCalledTimes(3);
    });
    finishRun(1);
    finishRun(2);
    await vi.waitFor(() => {
      expect(pipeline).toHaveBeenCalledTimes(4);
    });
    finishRun(3);
    await vi.waitFor(() => {
      expect(runner.stats()).toEqual({ running: 0, queued: 0 });
    });

    expect(maxInFlight()).toBe(2);
    for (const id of ids) {
      expect(store.get(id)?.status).toBe('completed');
    }
  });

  it('rejects a job when the queue is full and leaves its temp dir to the caller', async () => {
    const { pipeline } = createManualPipeline();
    const runner = createRunner({ pipeline, maxConcurrentJobs: 1, maxQueuedJobs: 1 });
    runner.submit(await createInput());
    runner.submit(await createInput());
    const rejected = await createInput();

    let error: unknown;
    try {
      runner.submit(rejected);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 503, code: 'JOB_QUEUE_FULL' });
    expect(runner.stats()).toEqual({ running: 1, queued: 1 });
    expect(await exists(rejected.tempDir)).toBe(true);
  });

  it('allows no waiting jobs with maxQueuedJobs = 0', async () => {
    const { pipeline } = createManualPipeline();
    const runner = createRunner({ pipeline, maxConcurrentJobs: 1, maxQueuedJobs: 0 });
    runner.submit(await createInput());
    const input = await createInput();

    expect(() => runner.submit(input)).toThrow(HttpError);
  });

  it('cancels a queued job without running it and removes its temp dir', async () => {
    const { pipeline } = createManualPipeline();
    const runner = createRunner({ pipeline, maxConcurrentJobs: 1 });
    runner.submit(await createInput());
    const input = await createInput();
    const id = runner.submit(input);
    const events = collectEvents(id);

    await expect(runner.cancel(id)).resolves.toBe(true);

    expect(await events).toEqual([{ type: 'cancelled' }]);
    expect(store.get(id)).toMatchObject({ status: 'cancelled', stage: 'queued' });
    expect(await exists(input.tempDir)).toBe(false);
    expect(runner.stats()).toEqual({ running: 1, queued: 0 });
    await tick();
    expect(pipeline).toHaveBeenCalledOnce();
  });

  it('frees the slot of a cancelled job for the next one', async () => {
    const { pipeline } = createManualPipeline();
    const runner = createRunner({ pipeline, maxConcurrentJobs: 1 });
    const first = runner.submit(await createInput());
    runner.submit(await createInput());
    await tick();

    await runner.cancel(first);

    await vi.waitFor(() => {
      expect(pipeline).toHaveBeenCalledTimes(2);
    });
  });

  it('treats a cancel of a finished job as done and of an unknown job as not found', async () => {
    const { pipeline, finishRun } = createManualPipeline();
    const runner = createRunner({ pipeline });
    const id = runner.submit(await createInput());
    const events = collectEvents(id);
    await tick();
    finishRun(0);
    await events;

    await expect(runner.cancel(id)).resolves.toBe(true);
    expect(store.get(id)?.status).toBe('completed');
    await expect(runner.cancel('00000000-0000-4000-8000-000000000000')).resolves.toBe(false);
  });
});

describe('createJobRunner — drain (graceful shutdown)', () => {
  const restarting = {
    code: 'SERVER_RESTARTING',
    message: 'The server is restarting for an update. Please try again in a minute.',
    requestId: 'req-1',
  };

  it('refuses new jobs once the drain has started', async () => {
    const { pipeline } = createManualPipeline();
    const runner = createRunner({ pipeline });
    await runner.drain(0);
    const input = await createInput();

    expect(() => {
      runner.assertAccepting();
    }).toThrow(expect.objectContaining({ status: 503, code: 'SERVER_RESTARTING' }));
    expect(() => runner.submit(input)).toThrow(
      expect.objectContaining({ status: 503, code: 'SERVER_RESTARTING' }),
    );
    expect(await exists(input.tempDir)).toBe(true);
  });

  it('lets a running job finish within the grace period', async () => {
    const { pipeline, finishRun } = createManualPipeline();
    const runner = createRunner({ pipeline });
    const id = runner.submit(await createInput());
    await tick();

    const drained = runner.drain(60_000);
    finishRun(0);
    await drained;

    expect(store.get(id)?.status).toBe('completed');
  });

  it('fails a job still running when the grace period ends, and removes its temp dir', async () => {
    const { pipeline, runs } = createManualPipeline();
    const runner = createRunner({ pipeline });
    const input = await createInput();
    const id = runner.submit(input);
    const events = collectEvents(id);
    await tick();
    runs[0]?.context.onStage('transcribing');

    await runner.drain(10);

    expect((await events).at(-1)).toEqual({ type: 'failed', error: restarting });
    expect(store.get(id)).toMatchObject({ status: 'failed', stage: 'transcribing' });
    expect(await exists(input.tempDir)).toBe(false);
    expect(runner.stats()).toEqual({ running: 0, queued: 0 });
    // An expected outcome, not a server error: no stack in the log.
    const line = logLines.find(({ msg }) => msg === 'Job failed');
    expect(line).toMatchObject({ level: 30, job: { errorCode: 'SERVER_RESTARTING' } });
    expect(line).not.toHaveProperty('err');
  });

  it('fails the waiting jobs at once, without running them', async () => {
    const { pipeline, runs, finishRun } = createManualPipeline();
    const runner = createRunner({ pipeline, maxConcurrentJobs: 1 });
    const running = runner.submit(await createInput());
    const waitingInput = await createInput();
    const waiting = runner.submit(waitingInput);
    await tick();
    runs[0]?.context.onStage('transcribing');

    const drained = runner.drain(60_000);
    await vi.waitFor(() => {
      expect(store.get(waiting)).toMatchObject({ status: 'failed', stage: 'queued' });
    });
    expect(await exists(waitingInput.tempDir)).toBe(false);
    expect(store.get(running)?.status).toBe('running');

    finishRun(0);
    await drained;
    expect(store.get(running)?.status).toBe('completed');
    expect(pipeline).toHaveBeenCalledOnce();
  });

  it('keeps a cancel by the user during the drain a cancel', async () => {
    const { pipeline } = createManualPipeline();
    const runner = createRunner({ pipeline });
    const id = runner.submit(await createInput());
    await tick();

    const drained = runner.drain(60_000);
    await runner.cancel(id);
    await drained;

    expect(store.get(id)?.status).toBe('cancelled');
  });
});
