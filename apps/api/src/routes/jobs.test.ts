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
} from '@voxscribe/shared';
import { createParser } from 'eventsource-parser';
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import type { Jobs, JobsOptions } from '../jobs';
import { createFakeTranscriptionProvider } from '../providers/transcription/fake';
import { createTestJobs } from '../test/create-test-jobs';

const AUDIO = Buffer.from('fake mp3 bytes');
const MP3 = { filename: 'talk.mp3', contentType: 'audio/mpeg' };
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

let baseDir: string;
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
    jobs: appJobs ?? jobs,
    tempDir: baseDir,
    maxUploadBytes: 1024,
    sseHeartbeatMs: 20,
  });
}

/** The per-job temp dirs currently on disk. */
async function tempDirs(): Promise<string[]> {
  return readdir(path.join(baseDir, 'voxscribe')).catch(() => []);
}

async function createJob(
  app: ReturnType<typeof createTestApp>,
  fields: Record<string, string> = {},
) {
  const req = request(app).post('/api/jobs');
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
  const response = await fetch(url, signal ? { signal } : {});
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

    const response = await request(app).post('/api/jobs').attach('file', AUDIO, MP3).expect(202);

    const { jobId } = CreateJobResponseSchema.parse(response.body);
    expect(response.get('Location')).toBe(`/api/jobs/${jobId}`);
    expect(jobs.store.get(jobId)).toBeDefined();
  });

  it('accepts a video', async () => {
    const app = createTestApp();

    await request(app)
      .post('/api/jobs')
      .attach('file', AUDIO, { filename: 'talk.mp4', contentType: 'video/mp4' })
      .expect(202);
  });

  it.each([
    {
      name: 'no file',
      send: (app: ReturnType<typeof createTestApp>) =>
        request(app).post('/api/jobs').field('mode', 'transcript'),
      status: 400,
      code: 'FILE_REQUIRED',
    },
    {
      name: 'an unsupported type',
      send: (app: ReturnType<typeof createTestApp>) =>
        request(app)
          .post('/api/jobs')
          .attach('file', AUDIO, { filename: 'notes.txt', contentType: 'text/plain' }),
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
    },
    {
      name: 'invalid options',
      send: (app: ReturnType<typeof createTestApp>) =>
        request(app).post('/api/jobs').field('mode', 'translation').attach('file', AUDIO, MP3),
      status: 400,
      code: 'VALIDATION_ERROR',
    },
    {
      name: 'a file over the limit',
      send: (app: ReturnType<typeof createTestApp>) =>
        request(app).post('/api/jobs').attach('file', Buffer.alloc(2048), MP3),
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

    const response = await request(app).post('/api/jobs').attach('file', AUDIO, MP3).expect(503);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('JOB_QUEUE_FULL');
    // Only the running job's dir: the rejected upload left nothing behind.
    expect(await tempDirs()).toHaveLength(1);
  });
});

describe('GET /api/jobs/:id', () => {
  it('returns the snapshot of a job', async () => {
    const app = createTestApp();
    const jobId = await createJob(app);

    await vi.waitFor(async () => {
      const response = await request(app).get(`/api/jobs/${jobId}`).expect(200);
      expect(JobSnapshotSchema.parse(response.body)).toMatchObject({
        id: jobId,
        status: 'completed',
        result: { mode: 'transcript' },
      });
    });
  });

  it.each([UNKNOWN_ID, 'not-a-uuid'])('answers 404 JOB_NOT_FOUND for %s', async (id) => {
    const app = createTestApp();

    const response = await request(app).get(`/api/jobs/${id}`).expect(404);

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

    await request(app).delete(`/api/jobs/${jobId}`).expect(204);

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

    await request(app).delete(`/api/jobs/${jobId}`).expect(204);

    expect(jobs.store.get(jobId)?.status).toBe('completed');
  });

  it('answers 404 for an unknown job', async () => {
    const app = createTestApp();

    await request(app).delete(`/api/jobs/${UNKNOWN_ID}`).expect(404);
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

    const response = await request(app).get(`/api/jobs/${UNKNOWN_ID}/events`).expect(404);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('JOB_NOT_FOUND');
  });
});
