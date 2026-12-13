import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  ApiErrorSchema,
  CreateJobResponseSchema,
  MeResponseSchema,
  type User,
} from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AppOptions, createApp } from '../app';
import type { QuotaOptions } from '../budget/quota';
import type { Jobs, JobsOptions } from '../jobs';
import {
  ADA,
  createTestAccess,
  createTestAuth,
  createTestQuota,
  EVE,
  sessionCookie,
  TEST_APP_ORIGIN,
} from '../test/create-test-auth';
import { createTestJobs, createTranscribeSpy } from '../test/create-test-jobs';

const GRACE: User = {
  ...ADA,
  id: 'oidc:grace',
  provider: 'oidc',
  email: 'grace@example.com',
  name: 'Grace',
};
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const MP3 = { filename: 'talk.mp3', contentType: 'audio/mpeg' };
/** 60 000 bytes ≈ 10 s at the bitrate the server assumes without ffmpeg. */
const AUDIO = Buffer.alloc(60_000);

const cookies: Record<string, string> = {};
let baseDir: string;
let jobs: Jobs;

beforeAll(async () => {
  for (const user of [ADA, GRACE, EVE]) {
    cookies[user.id] = await sessionCookie(user);
  }
});

beforeEach(async () => {
  baseDir = await mkdtemp(path.join(tmpdir(), 'voxscribe-access-test-'));
});

afterEach(async () => {
  await jobs.runner.cancelAll();
  jobs.store.dispose();
  await rm(baseDir, { recursive: true, force: true });
});

interface TestAppOptions {
  jobs?: Partial<JobsOptions>;
  quota?: Partial<QuotaOptions>;
  app?: Partial<AppOptions>;
}

function createTestApp(options: TestAppOptions = {}) {
  jobs = createTestJobs(options.jobs);
  return createApp({
    logger: pino({ level: 'silent' }),
    version: 'test',
    auth: createTestAuth({
      access: createTestAccess({
        allowedEmails: ['ada@example.com', 'grace@example.com'],
        allowedEmailDomains: [],
        adminEmails: [],
      }),
    }),
    jobs,
    quota: createTestQuota(options.quota),
    tempDir: baseDir,
    ...options.app,
  });
}

type TestApp = ReturnType<typeof createTestApp>;

/** A request as `user`'s browser sends it; `undefined` = nobody signed in. */
function as(user: User | undefined, req: request.Test) {
  void req.set('Origin', TEST_APP_ORIGIN);
  return user ? req.set('Cookie', cookies[user.id] ?? '') : req;
}

async function createJob(app: TestApp, user: User = ADA) {
  const response = await as(user, request(app).post('/api/jobs').attach('file', AUDIO, MP3)).expect(
    202,
  );
  return CreateJobResponseSchema.parse(response.body).jobId;
}

async function waitForFinish(jobId: string) {
  await vi.waitFor(() => {
    expect(['completed', 'failed', 'cancelled']).toContain(jobs.store.get(jobId)?.status);
  });
  return jobs.store.get(jobId);
}

async function tempDirs(): Promise<string[]> {
  return readdir(path.join(baseDir, 'voxscribe')).catch(() => []);
}

const ROUTES = [
  ['POST /api/jobs', (app: TestApp) => request(app).post('/api/jobs')],
  ['GET /api/jobs/:id', (app: TestApp) => request(app).get(`/api/jobs/${UNKNOWN_ID}`)],
  [
    'GET /api/jobs/:id/events',
    (app: TestApp) => request(app).get(`/api/jobs/${UNKNOWN_ID}/events`),
  ],
  ['DELETE /api/jobs/:id', (app: TestApp) => request(app).delete(`/api/jobs/${UNKNOWN_ID}`)],
  [
    'POST /api/jobs/:id/summary',
    (app: TestApp) => request(app).post(`/api/jobs/${UNKNOWN_ID}/summary`),
  ],
] as const;

describe('jobs access', () => {
  it.each(ROUTES)('%s needs a signed-in user', async (_route, send) => {
    const response = await as(undefined, send(createTestApp())).expect(401);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('UNAUTHENTICATED');
  });

  it.each(ROUTES)('%s refuses a user who is not allowed', async (_route, send) => {
    const response = await as(EVE, send(createTestApp())).expect(403);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('NOT_ALLOWED');
  });

  it.each([
    ['GET /api/jobs/:id', (app: TestApp, id: string) => request(app).get(`/api/jobs/${id}`)],
    [
      'GET /api/jobs/:id/events',
      (app: TestApp, id: string) => request(app).get(`/api/jobs/${id}/events`),
    ],
    ['DELETE /api/jobs/:id', (app: TestApp, id: string) => request(app).delete(`/api/jobs/${id}`)],
    [
      'POST /api/jobs/:id/summary',
      (app: TestApp, id: string) => request(app).post(`/api/jobs/${id}/summary`),
    ],
  ])('%s answers 404 for someone else’s job', async (_route, send) => {
    const app = createTestApp();
    const jobId = await createJob(app, ADA);
    await waitForFinish(jobId);

    const response = await as(GRACE, send(app, jobId)).expect(404);

    // The same answer as for an id that doesn't exist: nothing to learn by guessing ids.
    expect(ApiErrorSchema.parse(response.body).error.code).toBe('JOB_NOT_FOUND');
    expect(jobs.store.get(jobId)?.status).toBe('completed');
  });

  it('keeps the owner on the job and lets them read it', async () => {
    const app = createTestApp();
    const jobId = await createJob(app, ADA);

    expect(jobs.store.get(jobId)?.ownerId).toBe(ADA.id);
    await as(ADA, request(app).get(`/api/jobs/${jobId}`)).expect(200);
  });
});

describe('jobs budget', () => {
  it('refuses a new job before the upload when the minutes are used up', async () => {
    const app = createTestApp({ quota: { dailyMinutesPerUser: 0 } });

    // A tiny body: the server answers without reading it and closes the connection, which a
    // client still sending a larger one sees as a reset (like the early 503 of a full queue).
    const response = await as(
      ADA,
      request(app).post('/api/jobs').attach('file', Buffer.from('x'), MP3),
    ).expect(429);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('QUOTA_EXCEEDED');
    expect(await tempDirs()).toEqual([]);
    expect(jobs.runner.stats()).toEqual({ running: 0, queued: 0 });
  });

  it('fails a recording longer than the minutes left without calling the provider', async () => {
    const transcribe = createTranscribeSpy();
    // 6 seconds left, the recording is about 10.
    const app = createTestApp({
      jobs: { transcriptionProvider: { model: 'fake', transcribe } },
      quota: { dailyMinutesPerUser: 0.1 },
    });

    const job = await waitForFinish(await createJob(app));

    expect(job).toMatchObject({ status: 'failed', error: { code: 'QUOTA_EXCEEDED' } });
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('counts a finished job in GET /api/me', async () => {
    const app = createTestApp({ quota: { dailyMinutesPerUser: 30 } });

    await waitForFinish(await createJob(app));

    const response = await as(ADA, request(app).get('/api/me')).expect(200);
    expect(MeResponseSchema.parse(response.body).quota).toMatchObject({
      dailyLimitMin: 30,
      usedTodayMin: 0.2,
      remainingTodayMin: 29.8,
    });
  });
});

describe('rate limits', () => {
  it('limits new jobs per user, in the ApiError shape', async () => {
    const app = createTestApp({
      app: {
        rateLimits: {
          auth: { limit: 100, windowMs: 60_000 },
          createJob: { limit: 2, windowMs: 60_000 },
          accessRequest: { limit: 100, windowMs: 60_000 },
          api: { limit: 100, windowMs: 60_000 },
        },
      },
    });
    await createJob(app, ADA);
    await createJob(app, ADA);

    const response = await as(
      ADA,
      request(app).post('/api/jobs').attach('file', Buffer.from('x'), MP3),
    ).expect(429);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('RATE_LIMITED');
    expect(response.get('RateLimit')).toBeDefined();
    // Grace's own allowance is untouched.
    await createJob(app, GRACE);
  });

  describe('sign-in attempts', () => {
    const createAuthLimitedApp = () =>
      createTestApp({
        app: {
          rateLimits: {
            auth: { limit: 2, windowMs: 60_000 },
            createJob: { limit: 100, windowMs: 60_000 },
            accessRequest: { limit: 100, windowMs: 60_000 },
            api: { limit: 100, windowMs: 60_000 },
          },
        },
      });
    const devLogin = (app: ReturnType<typeof createTestApp>) =>
      request(app)
        .post('/api/auth/dev-login')
        .set('Origin', TEST_APP_ORIGIN)
        .send({ email: 'ada@example.com', name: 'Ada' });

    it('counts sign-in starts and dev logins together, per client', async () => {
      const app = createAuthLimitedApp();
      await request(app).get('/api/auth/login/oidc').expect(302);
      await devLogin(app).expect(200);

      const response = await devLogin(app).expect(429);

      expect(ApiErrorSchema.parse(response.body).error.code).toBe('RATE_LIMITED');
      expect(response.get('RateLimit')).toBeDefined();
    });

    it('sends a browser that navigated to a sign-in start back to the login page', async () => {
      const app = createAuthLimitedApp();
      await devLogin(app).expect(200);
      await devLogin(app).expect(200);

      const response = await request(app)
        .get('/api/auth/login/oidc')
        .set('Accept', 'text/html,application/xhtml+xml,*/*;q=0.8')
        .expect(302);

      expect(response.get('Location')).toBe('/login?error=RATE_LIMITED');
    });

    it('leaves the rest of a sign-in round trip to the general limit', async () => {
      const app = createAuthLimitedApp();
      await devLogin(app).expect(200);
      await devLogin(app).expect(200);

      // The login page, `/me` and logout run on every round trip: many sign-ins in a row
      // (or a tester) mustn't lock the login page itself.
      for (let i = 0; i < 3; i += 1) {
        await request(app).get('/api/auth/providers').expect(200);
        await request(app).get('/api/me').expect(200);
        await request(app).post('/api/auth/logout').set('Origin', TEST_APP_ORIGIN).expect(200);
      }
    });
  });

  it.each([
    ['trusted, each client is counted apart', 1, 200],
    ['not trusted, X-Forwarded-For is ignored', false, 429],
  ] as const)('with the proxy %s', async (_case, trustProxy, secondStatus) => {
    const app = createTestApp({
      app: {
        trustProxy,
        rateLimits: {
          auth: { limit: 100, windowMs: 60_000 },
          createJob: { limit: 100, windowMs: 60_000 },
          accessRequest: { limit: 100, windowMs: 60_000 },
          api: { limit: 1, windowMs: 60_000 },
        },
      },
    });

    await request(app).get('/api/health').set('X-Forwarded-For', '203.0.113.1').expect(200);
    await request(app)
      .get('/api/health')
      .set('X-Forwarded-For', '203.0.113.2')
      .expect(secondStatus);
  });
});
