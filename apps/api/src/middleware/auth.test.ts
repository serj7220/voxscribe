import { ApiErrorSchema, type User } from '@voxscribe/shared';
import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { requireAdmin, requireAllowed, requireAuth } from './auth';
import { errorHandler } from './error-handler';

const base: User = {
  id: 'google:1',
  provider: 'google',
  email: 'ada@example.com',
  name: 'Ada',
  role: 'user',
  allowed: true,
};

const USERS = {
  anonymous: undefined,
  notAllowed: { ...base, allowed: false },
  allowed: base,
  admin: { ...base, role: 'admin' },
} satisfies Record<string, User | undefined>;

/** `req.user` as `loadUser` would set it, then the guard under test. */
function createGuardApp(guard: RequestHandler, user: User | undefined) {
  const app = express();
  app.use((req, _res, next) => {
    if (user) {
      req.user = user;
    }
    next();
  });
  app.get('/guarded', guard, (_req, res) => {
    res.status(204).end();
  });
  app.use(errorHandler);
  return app;
}

describe.each([
  ['requireAuth', requireAuth, { anonymous: 401, notAllowed: 204, allowed: 204, admin: 204 }],
  ['requireAllowed', requireAllowed, { anonymous: 401, notAllowed: 403, allowed: 204, admin: 204 }],
  ['requireAdmin', requireAdmin, { anonymous: 401, notAllowed: 403, allowed: 403, admin: 204 }],
] as const)('%s', (_name, guard, expected) => {
  it.each(Object.entries(expected))('answers %s with %i', async (who, status) => {
    const app = createGuardApp(guard, USERS[who as keyof typeof USERS]);

    const response = await request(app).get('/guarded').expect(status);

    if (status === 401) {
      expect(ApiErrorSchema.parse(response.body).error.code).toBe('UNAUTHENTICATED');
    }
    if (status === 403) {
      expect(ApiErrorSchema.parse(response.body).error.code).toBe('NOT_ALLOWED');
    }
  });
});
