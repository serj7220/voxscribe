import { randomUUID } from 'node:crypto';
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  type AccessAuditRecord,
  AdminJobsPageSchema,
  AdminSummarySchema,
  AdminUsersResponseSchema,
  ApiErrorSchema,
  type AuditRecord,
  type JobAuditRecord,
  type SummaryAuditRecord,
  type User,
} from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { createAuditLog } from '../audit/audit-log';
import { createAuditReader } from '../audit/audit-reader';
import type { QuotaTracker } from '../budget/quota';
import type { Jobs } from '../jobs';
import { PRICES_AS_OF } from '../pricing/pricing';
import {
  ADA,
  createTestAccess,
  createTestAuth,
  createTestQuota,
  sessionCookie,
} from '../test/create-test-auth';
import { createTestJobs } from '../test/create-test-jobs';
import { createAdminStats } from './admin-stats';

const NOW = Date.parse('2026-11-30T10:00:00.000Z');

const ROOT: User = {
  id: 'oidc:root',
  provider: 'oidc',
  email: 'root@example.com',
  name: 'Root',
  role: 'admin',
  allowed: true,
};

let dir: string;
let jobs: Jobs;
let quota: QuotaTracker;
const cookies: Record<string, string> = {};

beforeAll(async () => {
  cookies[ADA.id] = await sessionCookie(ADA);
  cookies[ROOT.id] = await sessionCookie(ROOT);
});

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'voxscribe-admin-test-'));
});

afterEach(async () => {
  jobs.store.dispose();
  await rm(dir, { recursive: true, force: true });
});

function job(ts: string, overrides: Partial<JobAuditRecord> = {}): JobAuditRecord {
  return {
    v: 1,
    ts,
    type: 'job',
    requestId: randomUUID(),
    jobId: randomUUID(),
    userId: 'oidc:ada-google',
    email: 'ada@example.com',
    mode: 'transcript',
    sourceLang: 'en',
    mimeType: 'audio/mpeg',
    sizeBytes: 1_000_000,
    durationSec: 300,
    billedMin: 5,
    billedAt: ts,
    extraction: 'browser',
    models: { transcription: 'gpt-4o-transcribe' },
    costUsd: 0.03,
    processingMs: 12_000,
    status: 'completed',
    refunded: false,
    ...overrides,
  };
}

function summary(ts: string, overrides: Partial<SummaryAuditRecord> = {}): SummaryAuditRecord {
  return {
    v: 1,
    ts,
    type: 'summary',
    requestId: randomUUID(),
    jobId: randomUUID(),
    userId: 'oidc:ada-google',
    email: 'ada@example.com',
    lang: 'en',
    model: 'claude-sonnet-5',
    promptVersion: 'summarize@2',
    tokens: { in: 1000, out: 300 },
    costUsd: 0.007,
    processingMs: 5000,
    status: 'completed',
    ...overrides,
  };
}

const access: AccessAuditRecord = {
  v: 1,
  ts: '2026-11-30T09:40:00.000Z',
  type: 'access',
  action: 'allow',
  email: 'grace@example.com',
  byUserId: 'oidc:root',
};

/** November in the order it was written; October has one job. */
const adaEarlier = job('2026-11-12T08:00:00.000Z', {
  userId: 'oidc:ada-pass',
  billedMin: 10,
  costUsd: 0.06,
});
const adaToday = job('2026-11-30T09:00:00.000Z');
const adaSummary = summary('2026-11-30T09:10:00.000Z');
const graceFailed = job('2026-11-30T09:30:00.000Z', {
  userId: 'oidc:grace',
  email: 'grace@example.com',
  billedMin: 0,
  billedAt: undefined,
  costUsd: 0,
  status: 'failed',
  errorCode: 'EXTRACTION_FAILED',
  refunded: true,
});
const rootUnpriced = job('2026-11-30T09:45:00.000Z', {
  userId: 'oidc:root',
  email: 'root@example.com',
  billedMin: 2,
  models: { transcription: 'whisper-9' },
  costUsd: null,
});
// Summarized a job of October: no job this month.
const linSummary = summary('2026-11-30T09:50:00.000Z', {
  userId: 'oidc:lin',
  email: 'lin@example.com',
  costUsd: 0.002,
});
const adaOctober = job('2026-10-31T23:00:00.000Z', { billedMin: 3, costUsd: 0.018 });

const lines = (records: (AuditRecord | string)[]) =>
  records
    .map((record) => `${typeof record === 'string' ? record : JSON.stringify(record)}\n`)
    .join('');

async function writeFixture() {
  await writeFile(
    path.join(dir, 'audit-2026-11.jsonl'),
    lines([
      adaEarlier,
      adaToday,
      adaSummary,
      graceFailed,
      access,
      '{"broken',
      rootUnpriced,
      linSummary,
    ]),
  );
  await writeFile(path.join(dir, 'audit-2026-10.jsonl'), lines([adaOctober]));
}

function createTestApp() {
  const audit = createAuditLog({
    sink: { append: () => Promise.reject(new Error('ENOSPC')) },
    logger: pino({ level: 'silent' }),
  });
  quota = createTestQuota({ globalDailyMinutes: 180, now: () => NOW });
  jobs = createTestJobs();
  return {
    audit,
    app: createApp({
      logger: pino({ level: 'silent' }),
      version: 'test',
      auth: createTestAuth({
        access: createTestAccess({
          allowedEmails: ['ada@example.com'],
          allowedEmailDomains: [],
          adminEmails: ['root@example.com'],
        }),
      }),
      jobs,
      quota,
      adminStats: createAdminStats({
        reader: createAuditReader({ dir }),
        audit,
        quota,
        now: () => NOW,
      }),
    }),
  };
}

type TestApp = ReturnType<typeof createTestApp>['app'];

const get = (app: TestApp, url: string, user: User | null = ROOT) => {
  const req = request(app).get(url);
  return user ? req.set('Cookie', cookies[user.id] ?? '') : req;
};

const errorCode = (body: unknown) => ApiErrorSchema.parse(body).error.code;

describe('admin routes guard', () => {
  it.each(['/api/admin/summary', '/api/admin/users', '/api/admin/jobs', '/api/admin/nope'])(
    '%s: 401 for nobody, 403 for a user who is not an admin',
    async (url) => {
      const { app } = createTestApp();

      expect(errorCode((await get(app, url, null).expect(401)).body)).toBe('UNAUTHENTICATED');
      expect(errorCode((await get(app, url, ADA).expect(403)).body)).toBe('NOT_ALLOWED');
    },
  );

  it('answers an admin 404 for an unknown admin path', async () => {
    const { app } = createTestApp();

    await get(app, '/api/admin/nope').expect(404);
  });
});

describe('GET /api/admin/summary', () => {
  it('sums today and the month by ts, with the live global cap and the audit counters', async () => {
    await writeFixture();
    const { app, audit } = createTestApp();
    quota.forUser(ADA).reserve(90);
    audit.write(access);
    await audit.flush();

    const response = await get(app, '/api/admin/summary').expect(200);

    expect(AdminSummarySchema.parse(response.body)).toEqual({
      today: { day: '2026-11-30', jobs: 3, minutes: 7, costUsd: 0.039, unpricedRecords: 1 },
      month: { month: '2026-11', jobs: 4, minutes: 17, costUsd: 0.099, unpricedRecords: 1 },
      pricesAsOf: PRICES_AS_OF,
      globalCap: { limitMin: 180, usedMin: 1.5 },
      audit: { writeFailures: 1, malformedLines: 1 },
    });
  });

  it('reports zeros for a month without records', async () => {
    const { app } = createTestApp();

    const response = await get(app, '/api/admin/summary').expect(200);

    expect(AdminSummarySchema.parse(response.body).month).toEqual({
      month: '2026-11',
      jobs: 0,
      minutes: 0,
      costUsd: 0,
      unpricedRecords: 0,
    });
  });
});

describe('GET /api/admin/users', () => {
  it("groups this month's records by email, most minutes first", async () => {
    await writeFixture();
    const { app } = createTestApp();

    const response = await get(app, '/api/admin/users').expect(200);

    expect(AdminUsersResponseSchema.parse(response.body)).toEqual({
      month: '2026-11',
      users: [
        {
          email: 'ada@example.com',
          userIds: ['oidc:ada-pass', 'oidc:ada-google'],
          jobsToday: 1,
          minToday: 5,
          jobsMonth: 2,
          minMonth: 15,
          costMonthUsd: 0.097,
          lastJobAt: '2026-11-30T09:00:00.000Z',
        },
        {
          email: 'root@example.com',
          userIds: ['oidc:root'],
          jobsToday: 1,
          minToday: 2,
          jobsMonth: 1,
          minMonth: 2,
          costMonthUsd: 0,
          lastJobAt: '2026-11-30T09:45:00.000Z',
        },
        {
          email: 'grace@example.com',
          userIds: ['oidc:grace'],
          jobsToday: 1,
          minToday: 0,
          jobsMonth: 1,
          minMonth: 0,
          costMonthUsd: 0,
          lastJobAt: '2026-11-30T09:30:00.000Z',
        },
        {
          email: 'lin@example.com',
          userIds: ['oidc:lin'],
          jobsToday: 0,
          minToday: 0,
          jobsMonth: 0,
          minMonth: 0,
          costMonthUsd: 0.002,
          lastJobAt: null,
        },
      ],
    });
  });

  it('reads an earlier month, where nothing is today', async () => {
    await writeFixture();
    const { app } = createTestApp();

    const response = await get(app, '/api/admin/users?month=2026-10').expect(200);

    expect(AdminUsersResponseSchema.parse(response.body)).toEqual({
      month: '2026-10',
      users: [
        expect.objectContaining({
          email: 'ada@example.com',
          jobsToday: 0,
          minToday: 0,
          minMonth: 3,
        }),
      ],
    });
  });

  it('lists nobody for a month without a file', async () => {
    const { app } = createTestApp();

    const response = await get(app, '/api/admin/users?month=2025-01').expect(200);

    expect(response.body).toEqual({ month: '2025-01', users: [] });
  });

  it('refuses an invalid month with 400', async () => {
    const { app } = createTestApp();

    expect(errorCode((await get(app, '/api/admin/users?month=2026-13').expect(400)).body)).toBe(
      'VALIDATION_ERROR',
    );
  });
});

describe('GET /api/admin/jobs', () => {
  const jobIds = async (app: TestApp, query: string) => {
    const response = await get(app, `/api/admin/jobs${query}`).expect(200);
    return AdminJobsPageSchema.parse(response.body).jobs.map(({ jobId }) => jobId);
  };

  it('lists job records only, newest first, across months', async () => {
    await writeFixture();
    const { app } = createTestApp();

    const response = await get(app, '/api/admin/jobs').expect(200);

    expect(AdminJobsPageSchema.parse(response.body)).toEqual({
      jobs: [rootUnpriced, graceFailed, adaToday, adaEarlier, adaOctober],
      nextCursor: null,
    });
  });

  it.each([
    ['status', '?status=failed', [graceFailed]],
    ['email', '?email=Ada%40Example.com', [adaToday, adaEarlier, adaOctober]],
    ['one day', '?from=2026-11-12&to=2026-11-12', [adaEarlier]],
    ['from', '?from=2026-11-01', [rootUnpriced, graceFailed, adaToday, adaEarlier]],
    ['to', '?to=2026-10-31', [adaOctober]],
    ['email and status', '?email=ada%40example.com&status=failed', []],
  ])('filters by %s', async (_case, query, expected) => {
    await writeFixture();
    const { app } = createTestApp();

    expect(await jobIds(app, query)).toEqual(expected.map(({ jobId }) => jobId));
  });

  it('pages with a cursor that new jobs do not shift', async () => {
    await writeFixture();
    const { app } = createTestApp();

    const first = AdminJobsPageSchema.parse(
      (await get(app, '/api/admin/jobs?limit=2').expect(200)).body,
    );
    // A job finishes between the pages.
    await appendFile(
      path.join(dir, 'audit-2026-11.jsonl'),
      lines([job('2026-11-30T09:59:00.000Z')]),
    );
    const second = AdminJobsPageSchema.parse(
      (await get(app, `/api/admin/jobs?limit=2&cursor=${first.nextCursor ?? ''}`).expect(200)).body,
    );
    const third = AdminJobsPageSchema.parse(
      (await get(app, `/api/admin/jobs?limit=2&cursor=${second.nextCursor ?? ''}`).expect(200))
        .body,
    );

    expect(first.jobs).toEqual([rootUnpriced, graceFailed]);
    expect(second.jobs).toEqual([adaToday, adaEarlier]);
    expect(third).toEqual({ jobs: [adaOctober], nextCursor: null });
  });

  it('ends without a cursor when the page is exactly full', async () => {
    await writeFixture();
    const { app } = createTestApp();

    const response = await get(app, '/api/admin/jobs?limit=5').expect(200);

    expect(AdminJobsPageSchema.parse(response.body).nextCursor).toBeNull();
  });

  it.each([
    ['a page over 100', '?limit=101'],
    ['a cursor it did not issue', '?cursor=bm90LWEtY3Vyc29y'],
    ['to before from', '?from=2026-11-02&to=2026-11-01'],
  ])('refuses %s with 400', async (_case, query) => {
    const { app } = createTestApp();

    expect(errorCode((await get(app, `/api/admin/jobs${query}`).expect(400)).body)).toBe(
      'VALIDATION_ERROR',
    );
  });
});
