import type { User } from '@voxscribe/shared';
import express from 'express';
import { sealData } from 'iron-session';
import { pino } from 'pino';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TEST_SESSION_SECRET } from '../test/create-test-auth';
import { createSessions, type SessionsOptions } from './session';

const user: User = {
  id: 'oidc:12345',
  provider: 'oidc',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  role: 'user',
  allowed: true,
};

/** Sign in, ask who is signed in, sign out — nothing else, so only the sessions are tested. */
function createSessionApp(options: Partial<SessionsOptions> = {}) {
  const sessions = createSessions({
    secret: TEST_SESSION_SECRET,
    ttlHours: 1,
    secure: false,
    ...options,
  });
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: 'silent' }) }));
  app.post('/login', async (req, res) => {
    const sid = req.query['sid'];
    await sessions.start(req, res, user, typeof sid === 'string' ? sid : undefined);
    res.status(204).end();
  });
  app.get('/whoami', async (req, res) => {
    res.json({ user: (await sessions.read(req, res, req.log)) ?? null });
  });
  app.post('/logout', async (req, res) => {
    res.json({ ended: (await sessions.end(req, res)) ?? null });
  });
  return { app, sessions };
}

async function signIn(app: express.Express, query = ''): Promise<string> {
  const response = await request(app).post(`/login${query}`).expect(204);
  const [cookie] = response.get('Set-Cookie') ?? [];
  if (cookie === undefined) {
    throw new Error('No session cookie was set');
  }
  return cookie;
}

/** `name=value` of a `Set-Cookie` header — what the browser sends back. */
function toCookieHeader(setCookie: string): string {
  return setCookie.split(';')[0] ?? '';
}

afterEach(() => {
  vi.useRealTimers();
});

describe('session cookie', () => {
  it('is HttpOnly, SameSite=Lax, on every path, and not Secure in development', async () => {
    const { app } = createSessionApp();

    const cookie = await signIn(app);

    expect(cookie).toMatch(/^vx_session=/);
    expect(cookie).toMatch(/; HttpOnly/i);
    expect(cookie).toMatch(/; SameSite=Lax/i);
    expect(cookie).toMatch(/; Path=\//i);
    expect(cookie).not.toMatch(/; Secure/i);
    // A minute less than the TTL: the cookie is gone before the seal it holds expires.
    expect(cookie).toMatch(/; Max-Age=3540/i);
  });

  it('is Secure with a __Host- name in production', async () => {
    const { app, sessions } = createSessionApp({ secure: true });

    const cookie = await signIn(app);

    expect(sessions.cookieName).toBe('__Host-vx_session');
    expect(cookie).toMatch(/^__Host-vx_session=/);
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/; Path=\//i);
    expect(cookie).not.toMatch(/; Domain=/i);
  });

  it('holds no readable user data', async () => {
    const { app } = createSessionApp();

    const value = toCookieHeader(await signIn(app)).slice('vx_session='.length);

    // A seal is `*`-separated base64url parts; decoded, none may reveal the user (a short
    // substring check on the raw value would flake: random ciphertext can contain "ada").
    const decoded = decodeURIComponent(value)
      .split('*')
      .map((part) => Buffer.from(part, 'base64url').toString('latin1'))
      .join('\n');
    for (const secret of ['ada@example.com', 'Ada Lovelace', 'oidc:12345']) {
      expect(value).not.toContain(secret);
      expect(decoded).not.toContain(secret);
    }
  });
});

describe('Sessions.read', () => {
  it('returns the signed-in user', async () => {
    const { app } = createSessionApp();
    const cookie = toCookieHeader(await signIn(app));

    const response = await request(app).get('/whoami').set('Cookie', cookie).expect(200);

    expect(response.body).toEqual({ user });
  });

  it('is anonymous without a cookie', async () => {
    const { app } = createSessionApp();

    const response = await request(app).get('/whoami').expect(200);

    expect(response.body).toEqual({ user: null });
  });

  it('is anonymous with a tampered cookie', async () => {
    const { app } = createSessionApp();
    const cookie = toCookieHeader(await signIn(app));
    const index = cookie.length - 10;
    const tampered = `${cookie.slice(0, index)}${cookie[index] === 'A' ? 'B' : 'A'}${cookie.slice(index + 1)}`;

    const response = await request(app).get('/whoami').set('Cookie', tampered).expect(200);

    expect(response.body).toEqual({ user: null });
  });

  it('is anonymous with a cookie sealed with another secret', async () => {
    const { app: other } = createSessionApp({ secret: 'another-secret-also-32-characters-long' });
    const cookie = toCookieHeader(await signIn(other));
    const { app } = createSessionApp();

    const response = await request(app).get('/whoami').set('Cookie', cookie).expect(200);

    expect(response.body).toEqual({ user: null });
  });

  it('is anonymous once the session has expired', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { app } = createSessionApp({ ttlHours: 1 });
    const cookie = toCookieHeader(await signIn(app));

    // The browser drops the cookie a minute early; a client that keeps sending it is refused
    // once the seal expires (iron allows 60 s of clock skew on top of the TTL).
    vi.setSystemTime(Date.now() + 60 * 60 * 1000 + 61 * 1000);
    const response = await request(app).get('/whoami').set('Cookie', cookie).expect(200);

    expect(response.body).toEqual({ user: null });
  });

  it('signs out a cookie of an outdated shape', async () => {
    const { app } = createSessionApp();
    const seal = await sealData(
      { userId: 'oidc:12345', email: 'ada@example.com' },
      { password: TEST_SESSION_SECRET, ttl: 3600 },
    );

    const response = await request(app)
      .get('/whoami')
      .set('Cookie', `vx_session=${seal}`)
      .expect(200);

    expect(response.body).toEqual({ user: null });
    expect(response.get('Set-Cookie')?.[0]).toMatch(/^vx_session=;.*Max-Age=0/i);
  });
});

describe('Sessions.end', () => {
  it('clears the cookie', async () => {
    const { app } = createSessionApp();
    const cookie = toCookieHeader(await signIn(app));

    const response = await request(app).post('/logout').set('Cookie', cookie).expect(200);

    expect(response.get('Set-Cookie')?.[0]).toMatch(/^vx_session=;.*Max-Age=0/i);
  });

  it('returns the user and the IdP session id it ended, for the IdP logout', async () => {
    const { app } = createSessionApp();
    const cookie = toCookieHeader(await signIn(app, '?sid=idp-session-1'));

    const response = await request(app).post('/logout').set('Cookie', cookie).expect(200);

    expect(response.body).toEqual({ ended: { user, idpSessionId: 'idp-session-1' } });
  });

  it('returns no IdP session id when the IdP sent none', async () => {
    const { app } = createSessionApp();
    const cookie = toCookieHeader(await signIn(app));

    const response = await request(app).post('/logout').set('Cookie', cookie).expect(200);

    expect(response.body).toEqual({ ended: { user } });
  });

  it('returns nothing without a session', async () => {
    const { app } = createSessionApp();

    const response = await request(app).post('/logout').expect(200);

    expect(response.body).toEqual({ ended: null });
  });
});
