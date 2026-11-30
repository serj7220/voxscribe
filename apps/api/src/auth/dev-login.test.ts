import { ApiErrorSchema, MeResponseSchema } from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../app';
import {
  createTestAccess,
  createTestAuth,
  createTestQuota,
  TEST_APP_ORIGIN,
} from '../test/create-test-auth';
import { createTestJobs } from '../test/create-test-jobs';

function createTestApp(auth = createTestAuth()) {
  return createApp({
    logger: pino({ level: 'silent' }),
    version: 'test',
    auth,
    jobs: createTestJobs(),
    quota: createTestQuota(),
  });
}

function devLogin(app: ReturnType<typeof createTestApp>, body: unknown) {
  return request(app)
    .post('/api/auth/dev-login')
    .set('Origin', TEST_APP_ORIGIN)
    .send(body as object);
}

describe('POST /api/auth/dev-login', () => {
  it('signs in an allowed user and sets the session cookie', async () => {
    const app = createTestApp();

    const response = await devLogin(app, { email: 'Ada@Example.com', name: 'Ada' }).expect(200);

    expect(MeResponseSchema.parse(response.body)).toEqual({
      user: {
        id: 'dev:ada@example.com',
        provider: 'dev',
        email: 'ada@example.com',
        name: 'Ada',
        role: 'user',
        allowed: true,
      },
    });
    expect(response.get('Set-Cookie')?.[0]).toMatch(/^vx_session=[^;]+;.*HttpOnly/i);
  });

  it('signs in a user who is not on the allowlist, marked as not allowed', async () => {
    const app = createTestApp();

    const response = await devLogin(app, { email: 'eve@example.com', name: 'Eve' }).expect(200);

    expect(MeResponseSchema.parse(response.body).user).toMatchObject({
      allowed: false,
      role: 'user',
    });
  });

  it('makes an admin of an email in ADMIN_EMAILS', async () => {
    const app = createTestApp(
      createTestAuth({
        access: createTestAccess({
          allowedEmails: [],
          allowedEmailDomains: [],
          adminEmails: ['root@example.com'],
        }),
      }),
    );

    const response = await devLogin(app, { email: 'root@example.com', name: 'Root' }).expect(200);

    expect(MeResponseSchema.parse(response.body).user).toMatchObject({
      allowed: true,
      role: 'admin',
    });
  });

  it('rejects an invalid body with the fields', async () => {
    const response = await devLogin(createTestApp(), { email: 'ada', name: '' }).expect(400);

    const { error } = ApiErrorSchema.parse(response.body);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details?.map(({ field }) => field)).toEqual(['email', 'name']);
  });

  it('rejects malformed JSON as a client error', async () => {
    const response = await request(createTestApp())
      .post('/api/auth/dev-login')
      .set('Origin', TEST_APP_ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('BAD_REQUEST');
  });

  it('refuses a request from another origin', async () => {
    const response = await request(createTestApp())
      .post('/api/auth/dev-login')
      .set('Origin', 'https://evil.example.com')
      .send({ email: 'ada@example.com', name: 'Ada' })
      .expect(403);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('CSRF_REJECTED');
    expect(response.get('Set-Cookie')).toBeUndefined();
  });

  it('does not exist in OIDC mode', async () => {
    const app = createTestApp(createTestAuth({ mode: 'oidc' }));

    const response = await devLogin(app, { email: 'ada@example.com', name: 'Ada' }).expect(404);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('NOT_FOUND');
  });
});
