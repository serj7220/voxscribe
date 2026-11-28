import { describe, expect, it } from 'vitest';

import {
  CreateJobResponseSchema,
  type JobEvent,
  JobEventSchema,
  type JobSnapshot,
  JobSnapshotSchema,
  JobUploadFieldsSchema,
} from './job';
import type { TranscribeResponse } from './transcribe';

const JOB_ID = '6f1c1c2e-3b5a-4c47-9a8e-2d1f0b7c9e10';
const NOW = '2026-10-16T12:00:00.000Z';

const result: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'Hello.',
  processingMs: 1200,
  models: { transcription: 'fake' },
};

const pending: JobSnapshot = {
  id: JOB_ID,
  status: 'pending',
  stage: 'queued',
  createdAt: NOW,
  updatedAt: NOW,
};

describe('JobSnapshotSchema', () => {
  it.each<[string, JobSnapshot]>([
    ['a pending job', pending],
    ['a running job', { ...pending, status: 'running', stage: 'transcribing' }],
    [
      'a running job with progress',
      { ...pending, status: 'running', stage: 'translating', progress: { done: 2, total: 5 } },
    ],
    ['a completed job', { ...pending, status: 'completed', stage: 'transcribing', result }],
    [
      'a failed job',
      {
        ...pending,
        status: 'failed',
        stage: 'extracting',
        error: { code: 'EXTRACTION_FAILED', message: 'x' },
      },
    ],
    [
      'a job cancelled while queued',
      { ...pending, status: 'cancelled', error: { code: 'JOB_CANCELLED', message: 'x' } },
    ],
  ])('accepts %s', (_case, job) => {
    expect(JobSnapshotSchema.parse(job)).toEqual(job);
  });

  it.each<[string, string, unknown]>([
    ['a pending job in a running stage', 'stage', { ...pending, stage: 'transcribing' }],
    ['a running job in the queued stage', 'stage', { ...pending, status: 'running' }],
    ['a completed job in the queued stage', 'stage', { ...pending, status: 'completed', result }],
    [
      'progress on a job that is not running',
      'progress',
      { ...pending, progress: { done: 0, total: 1 } },
    ],
    [
      'progress beyond the total',
      'progress',
      { ...pending, status: 'running', stage: 'translating', progress: { done: 3, total: 2 } },
    ],
    [
      'a completed job without a result',
      'result',
      { ...pending, status: 'completed', stage: 'transcribing' },
    ],
    [
      'a result on a running job',
      'result',
      { ...pending, status: 'running', stage: 'transcribing', result },
    ],
    [
      'a failed job without an error',
      'error',
      { ...pending, status: 'failed', stage: 'transcribing' },
    ],
    [
      'an error on a completed job',
      'error',
      {
        ...pending,
        status: 'completed',
        stage: 'transcribing',
        result,
        error: { code: 'UPSTREAM_ERROR', message: 'x' },
      },
    ],
    [
      'a cancelled job with another error code',
      'error',
      { ...pending, status: 'cancelled', error: { code: 'UPSTREAM_ERROR', message: 'x' } },
    ],
    ['an id that is not a UUID', 'id', { ...pending, id: 'job-1' }],
    [
      'a timestamp with an offset',
      'createdAt',
      { ...pending, createdAt: '2026-10-16T14:00:00+02:00' },
    ],
  ])('rejects %s', (_case, field, job) => {
    const parsed = JobSnapshotSchema.safeParse(job);

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path[0])).toContain(field);
  });
});

describe('JobEventSchema', () => {
  it.each<JobEvent>([
    { type: 'snapshot', job: pending },
    { type: 'stage', stage: 'extracting' },
    { type: 'progress', stage: 'translating', done: 1, total: 3 },
    { type: 'completed', result },
    { type: 'failed', error: { code: 'UPSTREAM_TIMEOUT', message: 'x', requestId: 'r-1' } },
    { type: 'cancelled' },
  ])('accepts a $type event', (event) => {
    expect(JobEventSchema.parse(event)).toEqual(event);
  });

  it.each([
    ['an unknown type', { type: 'paused' }],
    ['a missing type', { stage: 'transcribing' }],
    ['a stage event with the queued stage', { type: 'stage', stage: 'queued' }],
    [
      'a progress event beyond the total',
      { type: 'progress', stage: 'translating', done: 4, total: 3 },
    ],
    [
      'a progress event with a zero total',
      { type: 'progress', stage: 'translating', done: 0, total: 0 },
    ],
    [
      'a snapshot event with an invalid job',
      { type: 'snapshot', job: { ...pending, stage: 'transcribing' } },
    ],
    ['a completed event without a result', { type: 'completed' }],
    [
      'a failed event with an unknown code',
      { type: 'failed', error: { code: 'OOPS', message: 'x' } },
    ],
  ])('rejects %s', (_case, event) => {
    expect(JobEventSchema.safeParse(event).success).toBe(false);
  });
});

describe('CreateJobResponseSchema', () => {
  it('accepts a job id', () => {
    expect(CreateJobResponseSchema.parse({ jobId: JOB_ID })).toEqual({ jobId: JOB_ID });
  });

  it('rejects a body without a job id', () => {
    expect(CreateJobResponseSchema.safeParse({}).success).toBe(false);
  });
});

describe('JobUploadFieldsSchema', () => {
  it('defaults to an upload the browser did not extract', () => {
    expect(JobUploadFieldsSchema.parse({})).toEqual({ extraction: 'none' });
  });

  it('accepts a browser extraction', () => {
    expect(JobUploadFieldsSchema.parse({ extraction: 'browser' })).toEqual({
      extraction: 'browser',
    });
  });

  it('rejects `server` — only the server itself can say that', () => {
    expect(JobUploadFieldsSchema.safeParse({ extraction: 'server' }).success).toBe(false);
  });
});
