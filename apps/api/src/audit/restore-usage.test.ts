import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type {
  AccessAuditRecord,
  AuditRecord,
  JobAuditRecord,
  SummaryAuditRecord,
} from '@voxscribe/shared';
import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { restoreQuotaUsage } from './restore-usage';

const NOW = Date.parse('2026-11-28T10:00:00.000Z');

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'voxscribe-restore-test-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A completed transcript job; `billedMin > 0` needs `billedAt`, a refund needs neither. */
function job(overrides: Partial<JobAuditRecord> = {}): JobAuditRecord {
  return {
    v: 1,
    ts: '2026-11-28T09:30:00.000Z',
    type: 'job',
    requestId: 'req-1',
    jobId: '3f2b8c1e-4a5d-4e6f-9a7b-8c9d0e1f2a3b',
    userId: 'oidc:auth0|ada',
    email: 'ada@example.com',
    mode: 'transcript',
    sourceLang: 'en',
    mimeType: 'audio/mpeg',
    sizeBytes: 1_000_000,
    durationSec: 300,
    billedMin: 5,
    billedAt: '2026-11-28T09:25:00.000Z',
    extraction: 'browser',
    models: { transcription: 'gpt-4o-transcribe' },
    costUsd: 0.03,
    processingMs: 12_000,
    status: 'completed',
    refunded: false,
    ...overrides,
  };
}

const refunded = (overrides: Partial<JobAuditRecord> = {}) =>
  job({
    billedMin: 0,
    billedAt: undefined,
    refunded: true,
    status: 'failed',
    errorCode: 'EXTRACTION_FAILED',
    ...overrides,
  });

const summary: SummaryAuditRecord = {
  v: 1,
  ts: '2026-11-28T09:40:00.000Z',
  type: 'summary',
  requestId: 'req-2',
  jobId: '3f2b8c1e-4a5d-4e6f-9a7b-8c9d0e1f2a3b',
  userId: 'oidc:auth0|ada',
  email: 'ada@example.com',
  lang: 'en',
  model: 'claude-sonnet-5',
  promptVersion: 'summarize@2',
  tokens: { in: 1463, out: 434 },
  costUsd: 0.007,
  processingMs: 5431,
  status: 'completed',
};

const access: AccessAuditRecord = {
  v: 1,
  ts: '2026-11-28T09:50:00.000Z',
  type: 'access',
  action: 'allow',
  email: 'grace@example.com',
  byUserId: 'oidc:auth0|root',
};

/** Writes the lines as the sink would: one per line, a newline after each. */
async function writeAuditFile(month: string, lines: (AuditRecord | string)[]) {
  const text = lines
    .map((line) => (typeof line === 'string' ? line : JSON.stringify(line)))
    .map((line) => `${line}\n`)
    .join('');
  await writeFile(path.join(dir, `audit-${month}.jsonl`), text);
}

function createLogger() {
  const lines: string[] = [];
  const logger = pino({}, { write: (line: string) => lines.push(line) });
  return { logger, lines };
}

const restore = (logger = pino({ level: 'silent' })) =>
  restoreQuotaUsage({ dir, logger, now: () => NOW });

describe('restoreQuotaUsage', () => {
  it("sums today's charged minutes per email", async () => {
    await writeAuditFile('2026-11', [
      job(),
      job({ billedMin: 2.5 }),
      job({ email: 'grace@example.com', userId: 'oidc:auth0|grace', billedMin: 0.133 }),
      // An admin: no personal limit, but the global cap counts their minutes.
      job({ email: 'root@example.com', userId: 'oidc:auth0|root', billedMin: 10 }),
    ]);

    const { seed, malformedLines } = await restore();

    expect(seed.day).toBe('2026-11-28');
    expect(Object.fromEntries(seed.perUserSec)).toEqual({
      'ada@example.com': 450,
      'grace@example.com': 0.133 * 60,
      'root@example.com': 600,
    });
    expect(malformedLines).toBe(0);
  });

  it('counts a job by the day its minutes were reserved, not the day it ended', async () => {
    await writeAuditFile('2026-11', [
      // Reserved before midnight, ended after it: the tracker charged it to yesterday.
      job({ billedAt: '2026-11-27T23:58:00.000Z', ts: '2026-11-28T00:03:00.000Z' }),
      job({ billedAt: '2026-11-27T10:00:00.000Z', ts: '2026-11-27T10:05:00.000Z' }),
      job({ billedMin: 1 }),
    ]);

    const { seed } = await restore();

    expect(Object.fromEntries(seed.perUserSec)).toEqual({ 'ada@example.com': 60 });
  });

  it('ignores refunded jobs, summaries and access changes', async () => {
    await writeAuditFile('2026-11', [refunded(), summary, access, job({ billedMin: 1 })]);

    const { seed } = await restore();

    expect(Object.fromEntries(seed.perUserSec)).toEqual({ 'ada@example.com': 60 });
  });

  it("reads only this month's file", async () => {
    await writeAuditFile('2026-10', [
      job({ ts: '2026-10-31T23:00:00.000Z', billedAt: '2026-10-31T22:55:00.000Z' }),
    ]);

    const { seed } = await restore();

    expect(seed.perUserSec.size).toBe(0);
  });

  it('skips and counts malformed lines, logging the count once but never their content', async () => {
    await writeAuditFile('2026-11', [
      job({ billedMin: 1 }),
      '{"v":1,"ts":"2026-11-28T09:31:00.000Z","type":"job","email":"cut@exam',
      'not json at all',
      // Valid JSON, but the strict schema refuses a file name.
      JSON.stringify({ ...job({ billedMin: 3 }), fileName: 'secret-board-meeting.mp3' }),
      '',
      job({ billedMin: 2 }),
    ]);
    const { logger, lines } = createLogger();

    const { seed, malformedLines } = await restore(logger);

    expect(Object.fromEntries(seed.perUserSec)).toEqual({ 'ada@example.com': 180 });
    expect(malformedLines).toBe(3);
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
    expect(entry).toMatchObject({
      level: 40,
      quota: { day: '2026-11-28', users: 1, minutes: 3 },
      audit: { malformedLines: 3 },
    });
    expect(lines[0]).not.toContain('cut@exam');
    expect(lines[0]).not.toContain('secret-board-meeting');
    expect(lines[0]).not.toContain('ada@example.com');
  });

  it('starts from zero when nothing was written this month', async () => {
    const { logger, lines } = createLogger();

    const { seed, malformedLines } = await restore(logger);

    expect(seed).toEqual({ day: '2026-11-28', perUserSec: new Map() });
    expect(malformedLines).toBe(0);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      level: 30,
      quota: { users: 0, minutes: 0 },
    });
  });

  it('starts from zero when the directory is missing', async () => {
    const { seed } = await restoreQuotaUsage({
      dir: path.join(dir, 'missing'),
      logger: pino({ level: 'silent' }),
      now: () => NOW,
    });

    expect(seed.perUserSec.size).toBe(0);
  });

  it("fails when this month's file exists but can't be read", async () => {
    // A directory in the file's place: opening or reading it fails with something else than ENOENT.
    await mkdir(path.join(dir, 'audit-2026-11.jsonl'));

    await expect(restore()).rejects.toThrow();
  });
});
