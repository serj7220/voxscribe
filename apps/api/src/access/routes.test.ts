import {
  type AccessAuditRecord,
  AccessEntrySchema,
  AccessListSchema,
  ApiErrorSchema,
  MeResponseSchema,
  type User,
} from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { createAuditLog } from '../audit/audit-log';
import { createMemoryAuditSink } from '../audit/audit-sink';
import type { Jobs } from '../jobs';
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
import { type AddedAccess, createMemoryAccessStore } from './access-store';

const NOW = Date.parse('2026-11-30T10:00:00.000Z');
const UNKNOWN_JOB = '3f2b8c1e-4a5d-4e6f-9a7b-8c9d0e1f2a3b';

const ROOT: User = {
  id: 'oidc:root',
  provider: 'oidc',
  email: 'root@example.com',
  name: 'Root',
  role: 'admin',
  allowed: true,
};

const GRACE: User = { ...EVE, id: 'oidc:grace', email: 'grace@example.com', name: 'Grace' };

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

function createTestApp(initial: AddedAccess[] = []) {
  const sink = createMemoryAuditSink();
  const lines: string[] = [];
  const logger = pino({}, { write: (line: string) => lines.push(line) });
  const audit = createAuditLog({ sink, logger });
  const access = createTestAccess(
    {
      allowedEmails: ['ada@example.com'],
      allowedEmailDomains: ['example.org'],
      adminEmails: ['root@example.com'],
    },
    { store: createMemoryAccessStore(initial), audit },
  );
  jobs = createTestJobs();
  const app = createApp({
    logger,
    version: 'test',
    auth: createTestAuth({ access }),
    jobs,
    quota: createTestQuota({ now: () => NOW }),
  });
  const accessRecords = async () => {
    await audit.flush();
    return sink.records.filter((record): record is AccessAuditRecord => record.type === 'access');
  };
  return { app, lines, accessRecords };
}

type TestApp = ReturnType<typeof createTestApp>['app'];

/** A request as `user`'s browser sends it; `undefined` = nobody signed in. */
function as(user: User | undefined, req: request.Test) {
  void req.set('Origin', TEST_APP_ORIGIN);
  return user ? req.set('Cookie', cookies[user.id] ?? '') : req;
}

const add = (app: TestApp, email: string, user: User = ROOT) =>
  as(user, request(app).post('/api/admin/access').send({ email }));

const revoke = (app: TestApp, email: string, user: User = ROOT) =>
  as(user, request(app).delete(`/api/admin/access/${encodeURIComponent(email)}`));

async function isAllowed(app: TestApp, user: User) {
  const response = await as(user, request(app).get('/api/me')).expect(200);
  return MeResponseSchema.parse(response.body).user?.allowed;
}

const errorCode = (body: unknown) => ApiErrorSchema.parse(body).error.code;

const graceAdded: AddedAccess = {
  email: 'grace@example.com',
  addedAt: '2026-11-29T09:00:00.000Z',
  addedBy: 'root@example.com',
};

describe('GET /api/admin/access', () => {
  it('lists the config and the admin page, with domains and admins', async () => {
    const { app } = createTestApp([graceAdded]);

    const response = await as(ROOT, request(app).get('/api/admin/access')).expect(200);

    expect(AccessListSchema.parse(response.body)).toEqual({
      entries: [
        { email: 'ada@example.com', source: 'env' },
        { ...graceAdded, source: 'admin' },
      ],
      domains: ['example.org'],
      admins: ['root@example.com'],
    });
  });

  it('shows an email that is in the config and was added too once, as the config', async () => {
    const { app } = createTestApp([{ ...graceAdded, email: 'ada@example.com' }]);

    const response = await as(ROOT, request(app).get('/api/admin/access')).expect(200);

    expect(AccessListSchema.parse(response.body).entries).toEqual([
      { email: 'ada@example.com', source: 'env' },
    ]);
  });
});

describe('access routes guard', () => {
  it.each([
    ['GET', (app: TestApp) => request(app).get('/api/admin/access')],
    [
      'POST',
      (app: TestApp) => request(app).post('/api/admin/access').send({ email: 'x@example.com' }),
    ],
    ['DELETE', (app: TestApp) => request(app).delete('/api/admin/access/ada%40example.com')],
  ])('%s: 401 for nobody, 403 for a user who is not an admin', async (_method, send) => {
    const { app, accessRecords } = createTestApp();

    expect(errorCode((await as(undefined, send(app)).expect(401)).body)).toBe('UNAUTHENTICATED');
    expect(errorCode((await as(ADA, send(app)).expect(403)).body)).toBe('NOT_ALLOWED');
    expect(await accessRecords()).toEqual([]);
  });

  it('refuses a change from another origin', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/api/admin/access')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookies[ROOT.id] ?? '')
      .send({ email: 'grace@example.com' })
      .expect(403);

    expect(errorCode(response.body)).toBe('CSRF_REJECTED');
    expect(await isAllowed(app, GRACE)).toBe(false);
  });
});

describe('POST /api/admin/access', () => {
  it('lets the user in on the next request, without signing in again, and audits it', async () => {
    const { app, accessRecords } = createTestApp();
    expect(await isAllowed(app, GRACE)).toBe(false);

    const response = await add(app, ' Grace@Example.COM ').expect(201);

    expect(AccessEntrySchema.parse(response.body)).toEqual({
      email: 'grace@example.com',
      source: 'admin',
      addedAt: expect.any(String) as string,
      addedBy: 'root@example.com',
    });
    expect(await isAllowed(app, GRACE)).toBe(true);
    await as(GRACE, request(app).get(`/api/jobs/${UNKNOWN_JOB}`)).expect(404);
    expect(await accessRecords()).toEqual([
      {
        v: 1,
        ts: expect.any(String) as string,
        type: 'access',
        action: 'allow',
        email: 'grace@example.com',
        byUserId: ROOT.id,
      },
    ]);
  });

  it('answers 200 with the first entry for a repeated add and audits nothing new', async () => {
    const { app, accessRecords } = createTestApp([graceAdded]);

    const response = await add(app, 'grace@example.com').expect(200);

    expect(AccessEntrySchema.parse(response.body)).toEqual({ ...graceAdded, source: 'admin' });
    expect(await accessRecords()).toEqual([]);
  });

  it.each([
    ['ALLOWED_EMAILS', 'ada@example.com'],
    ['ADMIN_EMAILS', 'root@example.com'],
  ])('refuses an email from %s with 409', async (_list, email) => {
    const { app, accessRecords } = createTestApp();

    const response = await add(app, email).expect(409);

    expect(errorCode(response.body)).toBe('ACCESS_MANAGED_IN_CONFIG');
    expect(await accessRecords()).toEqual([]);
  });

  it.each([['not-an-email'], [''], [42]])('refuses %j with 400 VALIDATION_ERROR', async (email) => {
    const { app } = createTestApp();

    const response = await as(ROOT, request(app).post('/api/admin/access').send({ email })).expect(
      400,
    );

    expect(errorCode(response.body)).toBe('VALIDATION_ERROR');
  });

  it('never writes the email to the app log', async () => {
    const { app, lines } = createTestApp();

    await add(app, 'grace@example.com').expect(201);
    await revoke(app, 'grace@example.com').expect(204);

    expect(lines.join('')).toContain('Access changed');
    expect(lines.join('')).not.toContain('grace@example.com');
  });
});

describe('DELETE /api/admin/access/:email', () => {
  it('locks the user out on the next request and audits it', async () => {
    const { app, accessRecords } = createTestApp([graceAdded]);
    expect(await isAllowed(app, GRACE)).toBe(true);

    await revoke(app, 'Grace@Example.com').expect(204);

    expect(await isAllowed(app, GRACE)).toBe(false);
    const refused = await as(GRACE, request(app).get(`/api/jobs/${UNKNOWN_JOB}`)).expect(403);
    expect(errorCode(refused.body)).toBe('NOT_ALLOWED');
    expect(await accessRecords()).toEqual([
      expect.objectContaining({ action: 'revoke', email: 'grace@example.com', byUserId: ROOT.id }),
    ]);
  });

  it('answers 204 for an email that is not on the list and audits nothing', async () => {
    const { app, accessRecords } = createTestApp();

    await revoke(app, 'nobody@example.com').expect(204);

    expect(await accessRecords()).toEqual([]);
  });

  it('keeps an email allowed by its domain', async () => {
    const lin: User = { ...GRACE, id: 'oidc:lin', email: 'lin@example.org' };
    cookies[lin.id] = await sessionCookie(lin);
    const { app } = createTestApp([{ ...graceAdded, email: 'lin@example.org' }]);

    await revoke(app, 'lin@example.org').expect(204);

    expect(await isAllowed(app, lin)).toBe(true);
  });

  it.each([
    ['ALLOWED_EMAILS', 'ada@example.com'],
    ['ADMIN_EMAILS', 'root@example.com'],
  ])('refuses an email from %s with 409', async (_list, email) => {
    const { app } = createTestApp();

    const response = await revoke(app, email).expect(409);

    expect(errorCode(response.body)).toBe('ACCESS_MANAGED_IN_CONFIG');
    expect(await isAllowed(app, ADA)).toBe(true);
  });

  it('refuses an invalid email with 400 VALIDATION_ERROR', async () => {
    const { app } = createTestApp();

    const response = await revoke(app, 'not-an-email').expect(400);

    expect(errorCode(response.body)).toBe('VALIDATION_ERROR');
  });
});
