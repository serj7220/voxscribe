import { mkdtemp, readdir, rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  ApiErrorSchema,
  CreateJobResponseSchema,
  type JobEvent,
  JobEventSchema,
  JobSnapshotSchema,
  SummaryResponseSchema,
} from '@voxscribe/shared';
import { createParser } from 'eventsource-parser';
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import type { Jobs, JobsOptions } from '../jobs';
import type { LlmProvider } from '../providers/llm';
import { createFakeLlmProvider } from '../providers/llm/fake';
import { createFakeTranscriptionProvider } from '../providers/transcription/fake';
import {
  ADA,
  createTestAuth,
  createTestQuota,
  sessionCookie,
  TEST_APP_ORIGIN,
} from '../test/create-test-auth';
import { createTestJobs } from '../test/create-test-jobs';

const AUDIO = Buffer.from('fake mp3 bytes');
const MP3 = { filename: 'talk.mp3', contentType: 'audio/mpeg' };
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

/** Ada's session: every jobs route needs a signed-in, allowed user. */
let adaCookie: string;
let baseDir: string;

beforeAll(async () => {
  adaCookie = await sessionCookie(ADA);
});
let jobs: Jobs;
let server: Server | undefined;

beforeEach(async () => {
  baseDir = await mkdtemp(path.join(tmpdir(), 'voxscribe-routes-test-'));
});

afterEach(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server?.close(resolve));
    server = undefined;
  }
  await jobs.runner.cancelAll();
  jobs.store.dispose();
  await rm(baseDir, { recursive: true, force: true });
});

function createTestApp(jobOptions: Partial<JobsOptions> = {}, appJobs?: Jobs) {
  jobs = createTestJobs(jobOptions);
  return createApp({
    logger: pino({ level: 'silent' }),
    version: 'test',
    auth: createTestAuth(),
    jobs: appJobs ?? jobs,
    quota: createTestQuota(),
    tempDir: baseDir,
    maxUploadBytes: 1024,
    sseHeartbeatMs: 20,
  });
}

/** Requests as Ada's browser sends them: with her session, and from our origin (`originCheck`). */
function get(app: ReturnType<typeof createTestApp>, url: string) {
  return request(app).get(url).set('Cookie', adaCookie);
}

function post(app: ReturnType<typeof createTestApp>, url: string) {
  return request(app).post(url).set('Origin', TEST_APP_ORIGIN).set('Cookie', adaCookie);
}

function del(app: ReturnType<typeof createTestApp>, url: string) {
  return request(app).delete(url).set('Origin', TEST_APP_ORIGIN).set('Cookie', adaCookie);
}

/** The per-job temp dirs currently on disk. */
async function tempDirs(): Promise<string[]> {
  return readdir(path.join(baseDir, 'voxscribe')).catch(() => []);
}

async function createJob(
  app: ReturnType<typeof createTestApp>,
  fields: Record<string, string> = {},
) {
  const req = post(app, '/api/jobs');
  for (const [name, value] of Object.entries(fields)) {
    void req.field(name, value);
  }
  const response = await req.attach('file', AUDIO, MP3).expect(202);
  return CreateJobResponseSchema.parse(response.body).jobId;
}

/** Real HTTP server on a free port: supertest can't read a stream while it's still open. */
async function listen(app: ReturnType<typeof createTestApp>): Promise<string> {
  const started = app.listen(0);
  server = started;
  await new Promise((resolve) => started.once('listening', resolve));
  return `http://127.0.0.1:${(started.address() as AddressInfo).port}`;
}

/** Reads an SSE stream until the server ends it; every event must match the shared schema. */
async function readEvents(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { headers: { Cookie: adaCookie }, ...(signal && { signal }) });
  const events: JobEvent[] = [];
  const comments: string[] = [];
  const parser = createParser({
    onEvent: ({ data }) => events.push(JobEventSchema.parse(JSON.parse(data))),
    onComment: (comment) => comments.push(comment),
  });
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const chunk = await reader?.read();
    if (!chunk || chunk.done) {
      break;
    }
    parser.feed(chunk.value);
  }
  return { response, events, comments };
}

describe('POST /api/jobs', () => {
  it('creates a job and answers 202 with its id and location', async () => {
    const app = createTestApp();

    const response = await post(app, '/api/jobs').attach('file', AUDIO, MP3).expect(202);

    const { jobId } = CreateJobResponseSchema.parse(response.body);
    expect(response.get('Location')).toBe(`/api/jobs/${jobId}`);
    expect(jobs.store.get(jobId)).toBeDefined();
  });

  it('accepts a video', async () => {
    const app = createTestApp();

    await post(app, '/api/jobs')
      .attach('file', AUDIO, { filename: 'talk.mp4', contentType: 'video/mp4' })
      .expect(202);
  });

  it.each([
    {
      name: 'no file',
      send: (app: ReturnType<typeof createTestApp>) =>
        post(app, '/api/jobs').field('mode', 'transcript'),
      status: 400,
      code: 'FILE_REQUIRED',
    },
    {
      name: 'an unsupported type',
      send: (app: ReturnType<typeof createTestApp>) =>
        post(app, '/api/jobs').attach('file', AUDIO, {
          filename: 'notes.txt',
          contentType: 'text/plain',
        }),
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
    },
    {
      name: 'invalid options',
      send: (app: ReturnType<typeof createTestApp>) =>
        post(app, '/api/jobs').field('mode', 'translation').attach('file', AUDIO, MP3),
      status: 400,
      code: 'VALIDATION_ERROR',
    },
    {
      name: 'a file over the limit',
      send: (app: ReturnType<typeof createTestApp>) =>
        post(app, '/api/jobs').attach('file', Buffer.alloc(2048), MP3),
      status: 413,
      code: 'FILE_TOO_LARGE',
    },
  ])(
    'rejects $name before creating a job and removes the upload',
    async ({ send, status, code }) => {
      const app = createTestApp();

      const response = await send(app).expect(status);

      expect(ApiErrorSchema.parse(response.body).error.code).toBe(code);
      expect(jobs.runner.stats()).toEqual({ running: 0, queued: 0 });
      expect(await tempDirs()).toEqual([]);
    },
  );

  it('answers 503 JOB_QUEUE_FULL when every slot and the queue are taken', async () => {
    const app = createTestApp({
      maxConcurrentJobs: 1,
      maxQueuedJobs: 0,
      transcriptionProvider: createFakeTranscriptionProvider({ delayMs: 60_000 }),
    });
    await createJob(app);

    const response = await post(app, '/api/jobs').attach('file', AUDIO, MP3).expect(503);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('JOB_QUEUE_FULL');
    // Only the running job's dir: the rejected upload left nothing behind.
    expect(await tempDirs()).toHaveLength(1);
  });

  it('answers 503 SERVER_RESTARTING once the shutdown drain has started', async () => {
    const app = createTestApp();
    await jobs.runner.drain(0);

    const response = await post(app, '/api/jobs').attach('file', AUDIO, MP3).expect(503);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('SERVER_RESTARTING');
    expect(await tempDirs()).toEqual([]);
  });
});

describe('GET /api/jobs/:id', () => {
  it('returns the snapshot of a job', async () => {
    const app = createTestApp();
    const jobId = await createJob(app);

    await vi.waitFor(async () => {
      const response = await get(app, `/api/jobs/${jobId}`).expect(200);
      expect(JobSnapshotSchema.parse(response.body)).toMatchObject({
        id: jobId,
        status: 'completed',
        result: { mode: 'transcript' },
      });
    });
  });

  it.each([UNKNOWN_ID, 'not-a-uuid'])('answers 404 JOB_NOT_FOUND for %s', async (id) => {
    const app = createTestApp();

    const response = await get(app, `/api/jobs/${id}`).expect(404);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('JOB_NOT_FOUND');
  });
});

describe('DELETE /api/jobs/:id', () => {
  it('cancels a running job: 204, then its stream ends with cancelled', async () => {
    const app = createTestApp({
      transcriptionProvider: createFakeTranscriptionProvider({ delayMs: 60_000 }),
    });
    const baseUrl = await listen(app);
    const jobId = await createJob(app);
    const stream = readEvents(`${baseUrl}/api/jobs/${jobId}/events`);
    await vi.waitFor(() => {
      expect(jobs.store.get(jobId)?.status).toBe('running');
    });

    await del(app, `/api/jobs/${jobId}`).expect(204);

    const { events } = await stream;
    expect(events.at(-1)).toEqual({ type: 'cancelled' });
    expect(jobs.store.get(jobId)).toMatchObject({ status: 'cancelled' });
    expect(await tempDirs()).toEqual([]);
  });

  it('is idempotent for a finished job', async () => {
    const app = createTestApp();
    const jobId = await createJob(app);
    await vi.waitFor(() => {
      expect(jobs.store.get(jobId)?.status).toBe('completed');
    });

    await del(app, `/api/jobs/${jobId}`).expect(204);

    expect(jobs.store.get(jobId)?.status).toBe('completed');
  });

  it('answers 404 for an unknown job', async () => {
    const app = createTestApp();

    await del(app, `/api/jobs/${UNKNOWN_ID}`).expect(404);
  });
});

describe('GET /api/jobs/:id/events', () => {
  it('streams snapshot → stages → completed with SSE headers', async () => {
    const app = createTestApp({
      transcriptionProvider: createFakeTranscriptionProvider({ delayMs: 300 }),
    });
    const baseUrl = await listen(app);
    const jobId = await createJob(app, { mode: 'summary', targetLang: 'ru' });
    // Open the stream mid-transcription, so the list below doesn't depend on timing.
    await vi.waitFor(
      () => {
        expect(jobs.store.get(jobId)?.stage).toBe('transcribing');
      },
      { interval: 5 },
    );

    const { response, events } = await readEvents(`${baseUrl}/api/jobs/${jobId}/events`);

    expect(response.headers.get('content-type')).toMatch(/^text\/event-stream/);
    expect(response.headers.get('cache-control')).toMatch(/no-cache/);
    expect(response.headers.get('x-accel-buffering')).toBe('no');
    expect(events.map((event) => (event.type === 'stage' ? event.stage : event.type))).toEqual([
      'snapshot',
      'summarizing',
      'completed',
    ]);
    // The job already reached `transcribing` when the stream opened: the snapshot carries it.
    expect(events[0]).toMatchObject({
      type: 'snapshot',
      job: { id: jobId, stage: 'transcribing' },
    });
  });

  it('sends only the snapshot for a finished job and ends the stream', async () => {
    const app = createTestApp();
    const baseUrl = await listen(app);
    const jobId = await createJob(app);
    await vi.waitFor(() => {
      expect(jobs.store.get(jobId)?.status).toBe('completed');
    });

    const { events } = await readEvents(`${baseUrl}/api/jobs/${jobId}/events`);

    expect(events).toEqual([
      { type: 'snapshot', job: expect.objectContaining({ status: 'completed' }) as unknown },
    ]);
  });

  it('sends heartbeat comments while the job is running', async () => {
    const app = createTestApp({
      transcriptionProvider: createFakeTranscriptionProvider({ delayMs: 200 }),
    });
    const baseUrl = await listen(app);
    const jobId = await createJob(app);

    const { comments } = await readEvents(`${baseUrl}/api/jobs/${jobId}/events`);

    expect(comments.length).toBeGreaterThan(0);
    expect(comments[0]).toBe('heartbeat');
  });

  it('removes the listener when the client disconnects', async () => {
    const testJobs = createTestJobs({
      transcriptionProvider: createFakeTranscriptionProvider({ delayMs: 60_000 }),
    });
    const unsubscribe = vi.fn();
    const subscribe = vi.fn<Jobs['store']['subscribe']>((id, listener) => {
      const off = testJobs.store.subscribe(id, listener);
      return () => {
        unsubscribe();
        off?.();
      };
    });
    const app = createTestApp({}, { ...testJobs, store: { ...testJobs.store, subscribe } });
    jobs = testJobs;
    const baseUrl = await listen(app);
    const jobId = await createJob(app);
    const controller = new AbortController();
    const stream = readEvents(`${baseUrl}/api/jobs/${jobId}/events`, controller.signal);
    await vi.waitFor(() => {
      expect(subscribe).toHaveBeenCalledOnce();
    });

    controller.abort();
    await stream.catch(() => undefined);

    await vi.waitFor(() => {
      expect(unsubscribe).toHaveBeenCalledOnce();
    });
    expect(jobs.store.get(jobId)?.status).toBe('running');
  });

  it('answers 404 JSON for an unknown job', async () => {
    const app = createTestApp();

    const response = await get(app, `/api/jobs/${UNKNOWN_ID}/events`).expect(404);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('JOB_NOT_FOUND');
  });
});

describe('POST /api/jobs/:id/summary', () => {
  async function createCompletedJob(
    app: ReturnType<typeof createTestApp>,
    fields: Record<string, string> = {},
  ) {
    const jobId = await createJob(app, fields);
    await vi.waitFor(() => {
      expect(jobs.store.get(jobId)?.status).toBe('completed');
    });
    return jobId;
  }

  it('summarizes a transcript and answers a repeated request with the same summary', async () => {
    const complete = vi.fn<LlmProvider['complete']>((input) =>
      createFakeLlmProvider({ transform: () => 'The gist.' }).complete(input),
    );
    const app = createTestApp({ llmProvider: { model: 'fake', complete } });
    const jobId = await createCompletedJob(app);

    const first = await post(app, `/api/jobs/${jobId}/summary`).expect(200);
    const second = await post(app, `/api/jobs/${jobId}/summary`).expect(200);

    expect(SummaryResponseSchema.parse(first.body)).toMatchObject({
      lang: 'auto',
      summary: 'The gist.',
      model: 'fake',
    });
    expect(second.body).toEqual(first.body);
    expect(complete).toHaveBeenCalledOnce();
  });

  it('summarizes a translation in its target language', async () => {
    const app = createTestApp();
    const jobId = await createCompletedJob(app, {
      sourceLang: 'en',
      mode: 'translation',
      targetLang: 'ru',
    });

    const response = await post(app, `/api/jobs/${jobId}/summary`).expect(200);

    expect(SummaryResponseSchema.parse(response.body).lang).toBe('ru');
  });

  it.each([UNKNOWN_ID, 'not-a-uuid'])('answers 404 JOB_NOT_FOUND for %s', async (id) => {
    const app = createTestApp();

    const response = await post(app, `/api/jobs/${id}/summary`).expect(404);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('JOB_NOT_FOUND');
  });

  it('answers 409 SUMMARY_NOT_AVAILABLE while the job is still running', async () => {
    const app = createTestApp({
      transcriptionProvider: createFakeTranscriptionProvider({ delayMs: 60_000 }),
    });
    const jobId = await createJob(app);

    const response = await post(app, `/api/jobs/${jobId}/summary`).expect(409);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('SUMMARY_NOT_AVAILABLE');
  });

  it('answers 409 SUMMARY_NOT_AVAILABLE for a result that already is a summary', async () => {
    const app = createTestApp();
    const jobId = await createCompletedJob(app, { mode: 'summary', targetLang: 'ru' });

    const response = await post(app, `/api/jobs/${jobId}/summary`).expect(409);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('SUMMARY_NOT_AVAILABLE');
  });

  it('answers 502 UPSTREAM_ERROR when the LLM fails, and keeps no summary', async () => {
    // Transcript mode doesn't call the LLM, so the job itself completes.
    const app = createTestApp({ llmProvider: createFakeLlmProvider({ fail: 'upstream' }) });
    const jobId = await createCompletedJob(app);

    const response = await post(app, `/api/jobs/${jobId}/summary`).expect(502);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('UPSTREAM_ERROR');
    expect(jobs.store.get(jobId)).not.toHaveProperty('summary');
  });

  it('aborts the LLM call when the client goes away', async () => {
    const signals: AbortSignal[] = [];
    const app = createTestApp({
      llmProvider: createFakeLlmProvider({
        delayMs: (input) => {
          if (input.signal) {
            signals.push(input.signal);
          }
          return 60_000;
        },
      }),
    });
    const baseUrl = await listen(app);
    const jobId = await createCompletedJob(app);
    const controller = new AbortController();

    const pending = fetch(`${baseUrl}/api/jobs/${jobId}/summary`, {
      method: 'POST',
      headers: { Origin: TEST_APP_ORIGIN, Cookie: adaCookie },
      signal: controller.signal,
    });
    await vi.waitFor(() => {
      expect(signals).toHaveLength(1);
    });
    controller.abort();
    await pending.catch(() => undefined);

    await vi.waitFor(() => {
      expect(signals[0]?.aborted).toBe(true);
    });
    expect(jobs.store.get(jobId)).not.toHaveProperty('summary');
  });
});
