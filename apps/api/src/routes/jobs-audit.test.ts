import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  ApiErrorSchema,
  CreateJobResponseSchema,
  type JobAuditRecord,
  type JobStatus,
  MeResponseSchema,
  type SummaryAuditRecord,
} from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import { type AuditLog, createAuditLog } from '../audit/audit-log';
import { type AuditSink, createFileAuditSink, createMemoryAuditSink } from '../audit/audit-sink';
import { restoreQuotaUsage } from '../audit/restore-usage';
import type { QuotaOptions } from '../budget/quota';
import type { Jobs, JobsOptions } from '../jobs';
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

/**
 * Without ffmpeg the server estimates the length from the size at 48 kbps: 48 000 bytes = 8 s,
 * which is 0.133 min in the record.
 */
const AUDIO = Buffer.alloc(48_000);
const MP3 = { filename: 'secret-board-meeting.mp3', contentType: 'audio/mpeg' };
const NOW = Date.parse('2026-11-28T10:00:00.000Z');

let adaCookie: string;
let baseDir: string;
let jobs: Jobs;
let sink: ReturnType<typeof createMemoryAuditSink>;
let audit: AuditLog;

beforeAll(async () => {
  adaCookie = await sessionCookie(ADA);
});

beforeEach(async () => {
  baseDir = await mkdtemp(path.join(tmpdir(), 'voxscribe-audit-routes-test-'));
});

afterEach(async () => {
  await jobs.runner.cancelAll();
  jobs.store.dispose();
  await rm(baseDir, { recursive: true, force: true });
});

function createTestApp(
  jobOptions: Partial<JobsOptions> = {},
  { auditSink, quota }: { auditSink?: AuditSink; quota?: Partial<QuotaOptions> } = {},
) {
  sink = createMemoryAuditSink();
  audit = createAuditLog({ sink: auditSink ?? sink, logger: pino({ level: 'silent' }) });
  jobs = createTestJobs({ audit, now: () => NOW, ...jobOptions });
  return createApp({
    logger: pino({ level: 'silent' }),
    version: 'test',
    auth: createTestAuth(),
    jobs,
    quota: createTestQuota({ now: () => NOW, ...quota }),
    tempDir: baseDir,
  });
}

type App = ReturnType<typeof createTestApp>;

async function createJob(app: App, fields: Record<string, string> = {}) {
  const req = request(app)
    .post('/api/jobs')
    .set('Origin', TEST_APP_ORIGIN)
    .set('Cookie', adaCookie);
  for (const [name, value] of Object.entries(fields)) {
    void req.field(name, value);
  }
  const response = await req.attach('file', AUDIO, MP3).expect(202);
  return CreateJobResponseSchema.parse(response.body).jobId;
}

async function finished(jobId: string, status: JobStatus) {
  await vi.waitFor(() => {
    expect(jobs.store.get(jobId)?.status).toBe(status);
  });
  await audit.flush();
}

const jobRecords = () =>
  sink.records.filter((record): record is JobAuditRecord => record.type === 'job');
const summaryRecords = () =>
  sink.records.filter((record): record is SummaryAuditRecord => record.type === 'summary');

describe('job audit records', () => {
  it('writes one record for a completed transcript, without the file name', async () => {
    const app = createTestApp();

    const jobId = await createJob(app);
    await finished(jobId, 'completed');

    expect(jobRecords()).toEqual([
      {
        v: 1,
        ts: '2026-11-28T10:00:00.000Z',
        type: 'job',
        requestId: expect.any(String) as string,
        jobId,
        userId: ADA.id,
        email: ADA.email,
        mode: 'transcript',
        sourceLang: 'auto',
        mimeType: 'audio/mpeg',
        sizeBytes: 48_000,
        durationSec: null,
        billedMin: 0.133,
        billedAt: '2026-11-28T10:00:00.000Z',
        extraction: 'none',
        models: { transcription: 'fake' },
        costUsd: 0,
        processingMs: expect.any(Number) as number,
        status: 'completed',
        refunded: false,
      },
    ]);
    expect(JSON.stringify(sink.records)).not.toContain('secret-board-meeting');
  });

  it('records a translation with its tokens, chunks and prompt version', async () => {
    const app = createTestApp();

    const jobId = await createJob(app, { mode: 'translation', targetLang: 'ru', sourceLang: 'en' });
    await finished(jobId, 'completed');

    expect(jobRecords()).toEqual([
      expect.objectContaining({
        mode: 'translation',
        sourceLang: 'en',
        targetLang: 'ru',
        models: { transcription: 'fake', llm: 'fake' },
        promptVersion: 'translate@1',
        tokens: { in: expect.any(Number) as number, out: expect.any(Number) as number },
        chunks: 1,
      }),
    ]);
  });

  it('records what the browser says it did with the file', async () => {
    const app = createTestApp();

    const jobId = await createJob(app, { extraction: 'browser' });
    await finished(jobId, 'completed');

    expect(jobRecords()[0]?.extraction).toBe('browser');
  });

  it('refuses an extraction value the browser may not send', async () => {
    const app = createTestApp();

    await request(app)
      .post('/api/jobs')
      .set('Origin', TEST_APP_ORIGIN)
      .set('Cookie', adaCookie)
      .field('extraction', 'server')
      .attach('file', AUDIO, MP3)
      .expect(400);
  });

  it('records a job refused by the quota as failed and charged nothing', async () => {
    // 0.1 min = 6 s left; the recording is 8 s.
    const app = createTestApp({}, { quota: { dailyMinutesPerUser: 0.1 } });

    const jobId = await createJob(app);
    await finished(jobId, 'failed');

    expect(jobRecords()).toEqual([
      expect.objectContaining({
        status: 'failed',
        errorCode: 'QUOTA_EXCEEDED',
        billedMin: 0,
        refunded: true,
      }),
    ]);
    expect(jobRecords()[0]).not.toHaveProperty('billedAt');
  });

  it('keeps the minutes of a job whose transcription failed upstream', async () => {
    const app = createTestApp({
      transcriptionProvider: createFakeTranscriptionProvider({ fail: 'upstream' }),
    });

    const jobId = await createJob(app);
    await finished(jobId, 'failed');

    expect(jobRecords()).toEqual([
      expect.objectContaining({
        status: 'failed',
        errorCode: 'UPSTREAM_ERROR',
        billedMin: 0.133,
        refunded: false,
      }),
    ]);
  });

  it('records a job cancelled while transcribing, its minutes kept', async () => {
    const app = createTestApp({
      transcriptionProvider: createFakeTranscriptionProvider({ delayMs: 10_000 }),
    });

    const jobId = await createJob(app);
    await vi.waitFor(() => {
      expect(jobs.store.get(jobId)?.stage).toBe('transcribing');
    });
    await jobs.runner.cancel(jobId);
    await audit.flush();

    expect(jobRecords()).toEqual([
      expect.objectContaining({
        status: 'cancelled',
        errorCode: 'JOB_CANCELLED',
        billedMin: 0.133,
        refunded: false,
      }),
    ]);
  });

  it('records a job cancelled in the queue, before it started', async () => {
    const app = createTestApp({
      maxConcurrentJobs: 1,
      transcriptionProvider: createFakeTranscriptionProvider({ delayMs: 10_000 }),
    });

    await createJob(app);
    const waiting = await createJob(app);
    await jobs.runner.cancel(waiting);
    await audit.flush();

    expect(jobRecords()).toEqual([
      expect.objectContaining({
        jobId: waiting,
        status: 'cancelled',
        durationSec: null,
        billedMin: 0,
        processingMs: 0,
        refunded: true,
      }),
    ]);
  });

  it('writes exactly one record per job when several run at once', async () => {
    const app = createTestApp({ maxConcurrentJobs: 2 });

    const ids = await Promise.all([createJob(app), createJob(app), createJob(app)]);
    await Promise.all(ids.map((id) => finished(id, 'completed')));

    expect(
      jobRecords()
        .map(({ jobId }) => jobId)
        .sort(),
    ).toEqual([...ids].sort());
  });

  it('still completes the job when its record cannot be written', async () => {
    const failing: AuditSink = { append: () => Promise.reject(new Error('EROFS')) };
    const app = createTestApp({}, { auditSink: failing });

    const jobId = await createJob(app);
    await finished(jobId, 'completed');

    expect(jobs.store.get(jobId)?.result?.transcript).toBeTypeOf('string');
    expect(audit.stats()).toEqual({ writeFailures: 1 });
  });
});

describe('summary audit records', () => {
  async function summarize(app: App, jobId: string, status = 200) {
    return request(app)
      .post(`/api/jobs/${jobId}/summary`)
      .set('Origin', TEST_APP_ORIGIN)
      .set('Cookie', adaCookie)
      .expect(status);
  }

  it('records the LLM call, and nothing for a summary answered from the job', async () => {
    const app = createTestApp();
    const jobId = await createJob(app, { sourceLang: 'en' });
    await finished(jobId, 'completed');

    await summarize(app, jobId);
    await summarize(app, jobId);
    await audit.flush();

    expect(summaryRecords()).toEqual([
      {
        v: 1,
        ts: '2026-11-28T10:00:00.000Z',
        type: 'summary',
        requestId: expect.any(String) as string,
        jobId,
        userId: ADA.id,
        email: ADA.email,
        lang: 'en',
        model: 'fake',
        promptVersion: 'summarize@2',
        tokens: { in: expect.any(Number) as number, out: expect.any(Number) as number },
        costUsd: 0,
        processingMs: expect.any(Number) as number,
        status: 'completed',
      },
    ]);
  });

  it('records a failed call with its error code and no tokens', async () => {
    const app = createTestApp({ llmProvider: createFakeLlmProvider({ fail: 'upstream' }) });
    const jobId = await createJob(app, { sourceLang: 'en' });
    await finished(jobId, 'completed');

    await summarize(app, jobId, 502);
    await audit.flush();

    expect(summaryRecords()).toEqual([
      expect.objectContaining({ status: 'failed', errorCode: 'UPSTREAM_ERROR', costUsd: 0 }),
    ]);
    expect(summaryRecords()[0]).not.toHaveProperty('tokens');
  });
});

describe('quota after a restart', () => {
  it('restores the minutes from the audit log: the same usage, the same 429', async () => {
    // 72 000 bytes at 48 kbps = 12 s = the whole daily limit of 0.2 min.
    const quota = { dailyMinutesPerUser: 0.2 };
    const auditDir = path.join(baseDir, 'audit');
    const before = createTestApp(
      {},
      { auditSink: await createFileAuditSink({ dir: auditDir }), quota },
    );
    const response = await request(before)
      .post('/api/jobs')
      .set('Origin', TEST_APP_ORIGIN)
      .set('Cookie', adaCookie)
      .attach('file', Buffer.alloc(72_000), MP3)
      .expect(202);
    await finished(CreateJobResponseSchema.parse(response.body).jobId, 'completed');
    const usageBefore = await usedToday(before);
    jobs.store.dispose();

    const { seed } = await restoreQuotaUsage({
      dir: auditDir,
      logger: pino({ level: 'silent' }),
      now: () => NOW,
    });
    const after = createTestApp({}, { quota: { ...quota, seed } });

    expect(usageBefore).toMatchObject({ usedTodayMin: 0.2, remainingTodayMin: 0 });
    expect(await usedToday(after)).toEqual(usageBefore);
    const refused = await request(after)
      .post('/api/jobs')
      .set('Origin', TEST_APP_ORIGIN)
      .set('Cookie', adaCookie)
      .attach('file', Buffer.from('x'), MP3)
      .expect(429);
    expect(ApiErrorSchema.parse(refused.body).error.code).toBe('QUOTA_EXCEEDED');
  });
});

async function usedToday(app: App) {
  const response = await request(app).get('/api/me').set('Cookie', adaCookie).expect(200);
  return MeResponseSchema.parse(response.body).quota;
}
