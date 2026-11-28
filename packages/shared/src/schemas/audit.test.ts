import { describe, expect, it } from 'vitest';

import {
  type AccessAuditRecord,
  AuditRecordSchema,
  type JobAuditRecord,
  JobAuditRecordSchema,
  type SummaryAuditRecord,
  SummaryAuditRecordSchema,
} from './audit';

const jobRecord: JobAuditRecord = {
  v: 1,
  ts: '2026-11-28T10:15:30.000Z',
  type: 'job',
  requestId: 'req-1',
  jobId: '3f2b8c1e-4a5d-4e6f-9a7b-8c9d0e1f2a3b',
  userId: 'oidc:auth0|12345',
  email: 'ada@example.com',
  mode: 'translation',
  sourceLang: 'auto',
  targetLang: 'ru',
  mimeType: 'audio/mpeg',
  sizeBytes: 5_880_000,
  durationSec: 385.6,
  billedMin: 6.43,
  billedAt: '2026-11-28T10:14:58.000Z',
  extraction: 'browser',
  models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
  promptVersion: 'translate@1',
  tokens: { in: 1508, out: 1622 },
  chunks: 1,
  costUsd: 0.0612,
  processingMs: 30_661,
  status: 'completed',
  refunded: false,
};

const transcriptRecord: JobAuditRecord = {
  v: 1,
  ts: '2026-11-28T10:15:30.000Z',
  type: 'job',
  requestId: 'req-2',
  jobId: '3f2b8c1e-4a5d-4e6f-9a7b-8c9d0e1f2a3c',
  userId: 'oidc:auth0|12345',
  email: 'ada@example.com',
  mode: 'transcript',
  sourceLang: 'en',
  mimeType: 'audio/mpeg',
  sizeBytes: 1_000,
  durationSec: null,
  billedMin: 0,
  extraction: 'none',
  models: { transcription: 'gpt-4o-transcribe' },
  costUsd: 0,
  processingMs: 120,
  status: 'failed',
  errorCode: 'EXTRACTION_FAILED',
  refunded: true,
};

const summaryRecord: SummaryAuditRecord = {
  v: 1,
  ts: '2026-11-28T10:20:00.000Z',
  type: 'summary',
  requestId: 'req-3',
  jobId: jobRecord.jobId,
  userId: jobRecord.userId,
  email: jobRecord.email,
  lang: 'ru',
  model: 'claude-sonnet-5',
  promptVersion: 'summarize@2',
  tokens: { in: 1466, out: 424 },
  costUsd: null,
  processingMs: 6_365,
  status: 'completed',
};

const accessRecord: AccessAuditRecord = {
  v: 1,
  ts: '2026-11-28T11:00:00.000Z',
  type: 'access',
  action: 'allow',
  email: 'eve@example.com',
  byUserId: 'oidc:auth0|12345',
};

const failureMessages = (record: unknown) => {
  const result = AuditRecordSchema.safeParse(record);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('AuditRecordSchema', () => {
  it.each([
    ['job (completed translation)', jobRecord],
    ['job (failed transcript, refunded)', transcriptRecord],
    ['summary', summaryRecord],
    ['access', accessRecord],
  ])('accepts a %s record', (_name, record) => {
    expect(AuditRecordSchema.parse(record)).toEqual(record);
  });

  it('rejects an unknown record type', () => {
    expect(AuditRecordSchema.safeParse({ ...accessRecord, type: 'login' }).success).toBe(false);
  });

  it('rejects another format version', () => {
    expect(AuditRecordSchema.safeParse({ ...accessRecord, v: 2 }).success).toBe(false);
  });

  // The privacy rule lives in the schema: strict objects have no room for these fields.
  it.each([
    ['job', jobRecord, 'fileName'],
    ['job', jobRecord, 'transcript'],
    ['job', jobRecord, 'ip'],
    ['summary', summaryRecord, 'summary'],
    ['access', accessRecord, 'ip'],
  ])('rejects a %s record with a `%s` key', (_type, record, key) => {
    expect(AuditRecordSchema.safeParse({ ...record, [key]: 'x' }).success).toBe(false);
  });

  it('rejects unknown keys in nested objects too', () => {
    const record = { ...jobRecord, models: { ...jobRecord.models, fileName: 'x' } };
    expect(AuditRecordSchema.safeParse(record).success).toBe(false);
    const tokens = { ...summaryRecord, tokens: { in: 1, out: 2, prompt: 'x' } };
    expect(AuditRecordSchema.safeParse(tokens).success).toBe(false);
  });

  it('rejects an email with capitals — the quota key is lowercase', () => {
    expect(AuditRecordSchema.safeParse({ ...accessRecord, email: 'Eve@example.com' }).success).toBe(
      false,
    );
  });

  it('rejects a timestamp that is not UTC', () => {
    const record = { ...accessRecord, ts: '2026-11-28T12:00:00+01:00' };
    expect(AuditRecordSchema.safeParse(record).success).toBe(false);
  });
});

describe('JobAuditRecordSchema invariants', () => {
  it('needs an error code for a failed job and none for a completed one', () => {
    const { errorCode: _code, ...noCode } = transcriptRecord;
    expect(failureMessages(noCode)).toEqual(['A failed record has an error code.']);
    expect(failureMessages({ ...jobRecord, errorCode: 'UPSTREAM_ERROR' })).toEqual([
      'A completed record has no error code.',
    ]);
  });

  it('allows a cancelled job with or without an error code', () => {
    const cancelled = { ...jobRecord, status: 'cancelled' };
    expect(failureMessages(cancelled)).toEqual([]);
    expect(failureMessages({ ...cancelled, errorCode: 'JOB_CANCELLED' })).toEqual([]);
  });

  it('ties the target language and the LLM model to the mode', () => {
    const { targetLang: _lang, ...noTarget } = jobRecord;
    expect(failureMessages(noTarget)).toEqual([
      'A translation or a summary has a target language, a transcript has none.',
    ]);
    expect(
      failureMessages({
        ...transcriptRecord,
        models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
      }),
    ).toEqual(['A transcript uses no LLM.']);
  });

  it('has `billedAt` exactly when minutes were charged', () => {
    const { billedAt: _at, ...noBilledAt } = jobRecord;
    expect(failureMessages(noBilledAt)).toEqual([
      'A record has `billedAt` exactly when minutes were charged.',
    ]);
    expect(failureMessages({ ...transcriptRecord, billedAt: jobRecord.billedAt })).toEqual([
      'A record has `billedAt` exactly when minutes were charged.',
    ]);
  });

  it('charges a refunded job nothing', () => {
    expect(failureMessages({ ...jobRecord, refunded: true })).toEqual([
      'A refunded job is charged nothing.',
    ]);
  });

  it('accepts only the known extraction paths', () => {
    expect(JobAuditRecordSchema.safeParse({ ...jobRecord, extraction: 'server' }).success).toBe(
      true,
    );
    expect(JobAuditRecordSchema.safeParse({ ...jobRecord, extraction: 'cdn' }).success).toBe(false);
  });
});

describe('SummaryAuditRecordSchema invariants', () => {
  it('needs the tokens of a completed call', () => {
    const { tokens: _tokens, ...noTokens } = summaryRecord;
    expect(SummaryAuditRecordSchema.safeParse(noTokens).success).toBe(false);
  });

  it('accepts a failed call without tokens', () => {
    const { tokens: _tokens, ...noTokens } = summaryRecord;
    const failed = { ...noTokens, status: 'failed', errorCode: 'UPSTREAM_ERROR' };
    expect(SummaryAuditRecordSchema.safeParse(failed).success).toBe(true);
  });
});
