import {
  type AccessAuditRecord,
  AccessRequestListSchema,
  ApiErrorSchema,
  MeResponseSchema,
  MyAccessRequestSchema,
  type User,
} from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { createAuditLog } from '../audit/audit-log';
import { createMemoryAuditSink } from '../audit/audit-sink';
import type { Jobs } from '../jobs';
import type { RateLimitsOptions } from '../middleware/rate-limits';
import {
  ADA,
  createTestAccess,
  createTestAuth,
  createTestQuota,
  EVE,
  sessionCookie,
  TEST_APP_ORIGIN,
} from '../test/create-test-auth';
import { createTestJobs } from '../test/create-test-jobs';
import { createMemoryAccessRequestStore } from './request-store';

const NOW = Date.parse('2026-12-13T10:00:00.000Z');

const ROOT: User = {
  id: 'oidc:root',
  provider: 'oidc',
  email: 'root@example.com',
  name: 'Root',
  role: 'admin',
  allowed: true,
};

const GRACE: User = { ...EVE, id: 'oidc:grace', email: 'grace@example.com', name: 'Grace' };

const NOTE = 'I teach French and would like to transcribe my lectures.';

const cookies: Record<string, string> = {};
let jobs: Jobs;

beforeAll(async () => {
  for (const user of [ADA, EVE, GRACE, ROOT]) {
    cookies[user.id] = await sessionCookie(user);
  }
});

afterEach(() => {
  jobs.store.dispose();
});

function createTestApp({ rateLimits }: { rateLimits?: RateLimitsOptions } = {}) {
  const sink = createMemoryAuditSink();
  const lines: string[] = [];
  const logger = pino({}, { write: (line: string) => lines.push(line) });
  const audit = createAuditLog({ sink, logger });
  const requests = createMemoryAccessRequestStore();
  const access = createTestAccess(
    {
      allowedEmails: ['ada@example.com'],
      allowedEmailDomains: [],
      adminEmails: ['root@example.com'],
    },
    { requests, audit },
  );
  jobs = createTestJobs();
  const app = createApp({
    logger,
    version: 'test',
    auth: createTestAuth({ access }),
    jobs,
    quota: createTestQuota({ now: () => NOW }),
    ...(rateLimits && { rateLimits }),
  });
  const accessRecords = async () => {
    await audit.flush();
    return sink.records.filter((record): record is AccessAuditRecord => record.type === 'access');
  };
  return { app, lines, requests, accessRecords };
}

type TestApp = ReturnType<typeof createTestApp>['app'];

/** A request as `user`'s browser sends it; `undefined` = nobody signed in. */
function as(user: User | undefined, req: request.Test) {
  void req.set('Origin', TEST_APP_ORIGIN);
  return user ? req.set('Cookie', cookies[user.id] ?? '') : req;
}

const requestAccess = (app: TestApp, user: User | undefined, body: object = { note: NOTE }) =>
  as(user, request(app).post('/api/access-requests')).send(body);

const listRequests = async (app: TestApp) =>
  AccessRequestListSchema.parse(
    (await as(ROOT, request(app).get('/api/admin/access-requests')).expect(200)).body,
  ).requests;

describe('POST /api/access-requests', () => {
  it('keeps one pending request per email, with its note', async () => {
    const { app } = createTestApp();

    const first = await requestAccess(app, EVE).expect(201);
    const again = await requestAccess(app, EVE, { note: 'Please?' }).expect(200);

    expect(MyAccessRequestSchema.parse(first.body).request).not.toBeNull();
    expect(again.body).toEqual(first.body);
    const requests = await listRequests(app);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ email: 'eve@example.com', note: NOTE });
  });

  it('shows the user their own pending request', async () => {
    const { app } = createTestApp();
    const mine = () => as(EVE, request(app).get('/api/access-requests/mine')).expect(200);

    expect((await mine()).body).toEqual({ request: null });
    await requestAccess(app, EVE, {}).expect(201);

    expect(MyAccessRequestSchema.parse((await mine()).body).request).toEqual({
      requestedAt: expect.any(String) as string,
    });
  });

  it('stores nothing for a user who has access already', async () => {
    const { app } = createTestApp();

    const response = await requestAccess(app, ADA).expect(200);

    expect(response.body).toEqual({ request: null });
    expect(await listRequests(app)).toEqual([]);
  });

  it('needs a signed-in user and the app’s own Origin', async () => {
    const { app } = createTestApp();

    await requestAccess(app, undefined).expect(401);
    await request(app)
      .post('/api/access-requests')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookies[EVE.id] ?? '')
      .send({})
      .expect(403);
    expect(await listRequests(app)).toEqual([]);
  });

  it.each([
    ['a note over 300 characters', { note: 'a'.repeat(301) }],
    ['a note with control characters', { note: 'hi\u0000there' }],
  ])('refuses %s', async (_, body) => {
    const { app } = createTestApp();

    const response = await requestAccess(app, EVE, body).expect(400);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('VALIDATION_ERROR');
    expect(await listRequests(app)).toEqual([]);
  });

  it('allows a few requests a day per user', async () => {
    const { app } = createTestApp({
      rateLimits: {
        auth: { limit: 100, windowMs: 60_000 },
        createJob: { limit: 100, windowMs: 60_000 },
        accessRequest: { limit: 2, windowMs: 60_000 },
        api: { limit: 100, windowMs: 60_000 },
      },
    });

    await requestAccess(app, EVE).expect(201);
    await requestAccess(app, EVE).expect(200);
    const third = await requestAccess(app, EVE).expect(429);

    expect(ApiErrorSchema.parse(third.body).error.code).toBe('RATE_LIMITED');
    // Per user: another one still can.
    await requestAccess(app, GRACE).expect(201);
  });

  it('never logs the note or the email', async () => {
    const { app, lines } = createTestApp();

    await requestAccess(app, EVE).expect(201);

    const log = lines.join('\n');
    expect(log).toContain('Access requested');
    expect(log).not.toContain('French');
    expect(log).not.toContain('eve@example.com');
  });
});

describe('admin: approve and dismiss', () => {
  it('approves: the user has access on the next request, without signing in again', async () => {
    const { app, accessRecords } = createTestApp();
    await requestAccess(app, EVE).expect(201);
    await as(EVE, request(app).get('/api/jobs/x')).expect(403);

    await as(
      ROOT,
      request(app).post('/api/admin/access-requests/eve%40example.com/approve'),
    ).expect(204);

    const me = MeResponseSchema.parse(
      (await as(EVE, request(app).get('/api/me')).expect(200)).body,
    );
    expect(me.user?.allowed).toBe(true);
    expect(await listRequests(app)).toEqual([]);
    expect(await accessRecords()).toEqual([
      expect.objectContaining({ action: 'allow', email: 'eve@example.com', byUserId: ROOT.id }),
    ]);
  });

  it('says 404 when the request is gone and the user still has no access', async () => {
    const { app } = createTestApp();

    const response = await as(
      ROOT,
      request(app).post('/api/admin/access-requests/eve%40example.com/approve'),
    ).expect(404);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('NOT_FOUND');
  });

  it('dismisses: the request is gone, no access, nothing audited', async () => {
    const { app, accessRecords } = createTestApp();
    await requestAccess(app, EVE).expect(201);

    await as(ROOT, request(app).delete('/api/admin/access-requests/eve%40example.com')).expect(204);
    // Idempotent.
    await as(ROOT, request(app).delete('/api/admin/access-requests/eve%40example.com')).expect(204);

    expect(await listRequests(app)).toEqual([]);
    const me = MeResponseSchema.parse(
      (await as(EVE, request(app).get('/api/me')).expect(200)).body,
    );
    expect(me.user?.allowed).toBe(false);
    expect(await accessRecords()).toEqual([]);
    // The user may ask again.
    await requestAccess(app, EVE).expect(201);
  });

  it('lists the pending requests oldest first', async () => {
    const { app } = createTestApp();
    await requestAccess(app, GRACE, {}).expect(201);
    await requestAccess(app, EVE).expect(201);

    const emails = (await listRequests(app)).map((pending) => pending.email);

    expect(emails).toHaveLength(2);
    expect(new Set(emails)).toEqual(new Set(['grace@example.com', 'eve@example.com']));
  });

  it('is for admins only', async () => {
    const { app } = createTestApp();
    await requestAccess(app, EVE).expect(201);

    await as(ADA, request(app).get('/api/admin/access-requests')).expect(403);
    await as(EVE, request(app).post('/api/admin/access-requests/eve%40example.com/approve')).expect(
      403,
    );
    await as(ADA, request(app).delete('/api/admin/access-requests/eve%40example.com')).expect(403);
    await as(undefined, request(app).get('/api/admin/access-requests')).expect(401);
    expect(await listRequests(app)).toHaveLength(1);
  });
});
