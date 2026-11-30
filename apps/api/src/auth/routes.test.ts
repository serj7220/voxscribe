import { Writable } from 'node:stream';

import {
  AuthProvidersResponseSchema,
  LogoutResponseSchema,
  MeResponseSchema,
} from '@voxscribe/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { type AuthOptions, createApp } from '../app';
import { createLogger } from '../lib/logger';
import {
  createTestAccess,
  createTestAuth,
  createTestQuota,
  TEST_APP_ORIGIN,
} from '../test/create-test-auth';
import { createTestJobs } from '../test/create-test-jobs';
import type { AuthProvider, ExternalProviderId, Identity } from './providers';
import { MissingClaimError } from './providers/oidc';

const CODE = 'one-time-code-from-the-provider';
const IDP_SESSION_ID = 'idp-session-7f3a';

/**
 * Behaves like a provider without the network: the authorization URL carries what it was given,
 * and the callback checks the state the way openid-client does.
 */
function createFakeProvider(
  identity: Partial<Identity> = {},
  {
    unavailable = false,
    logout = 'supported',
  }: { unavailable?: boolean; logout?: 'supported' | 'none' | 'unavailable' } = {},
) {
  const provider: AuthProvider = {
    id: 'oidc',
    label: 'IdP',
    createAuthorizationUrl({ state, nonce, codeChallenge }, extraParams = {}) {
      if (unavailable) {
        return Promise.reject(new Error('discovery failed'));
      }
      const url = new URL('https://idp.example.com/authorize');
      url.search = new URLSearchParams({
        ...extraParams,
        state,
        nonce,
        code_challenge: codeChallenge,
      }).toString();
      return Promise.resolve(url);
    },
    createLogoutUrl({ sessionId, postLogoutRedirectUri }) {
      if (logout === 'unavailable') {
        return Promise.reject(new Error('discovery failed'));
      }
      if (logout === 'none') {
        return Promise.resolve(undefined);
      }
      const url = new URL('https://idp.example.com/logout');
      url.search = new URLSearchParams({
        post_logout_redirect_uri: postLogoutRedirectUri,
        ...(sessionId !== undefined && { logout_hint: sessionId }),
      }).toString();
      return Promise.resolve(url);
    },
    handleCallback(currentUrl, checks) {
      const error = currentUrl.searchParams.get('error');
      if (error !== null) {
        return Promise.reject(Object.assign(new Error('authorization error'), { error }));
      }
      if (currentUrl.searchParams.get('state') !== checks.state) {
        return Promise.reject(new Error('state mismatch'));
      }
      return Promise.resolve({
        provider: 'oidc',
        subject: '583231',
        email: 'Ada@Example.com',
        emailVerified: true,
        name: 'Ada Lovelace',
        avatarUrl: 'https://avatars.example.com/u/583231',
        sessionId: IDP_SESSION_ID,
        ...identity,
      });
    },
  };
  return provider;
}

function createTestApp(auth: Partial<AuthOptions> = {}) {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  const app = createApp({
    logger: createLogger({ level: 'info', pretty: false, destination }),
    version: 'test',
    auth: createTestAuth({ providers: [createFakeProvider()], ...auth }),
    jobs: createTestJobs(),
    quota: createTestQuota(),
  });
  return { app, log: () => lines.join('') };
}

type TestApp = ReturnType<typeof createTestApp>['app'];

function cookieValue(setCookies: string[] | undefined, name: string): string | undefined {
  const header = setCookies?.find((cookie) => cookie.startsWith(`${name}=`));
  return header?.split(';')[0];
}

/** Starts a sign-in: the transaction cookie and the provider's state. */
async function startLogin(app: TestApp, query = '') {
  const response = await request(app).get(`/api/auth/login/oidc${query}`).expect(302);
  const location = new URL(response.get('Location') ?? '');
  const transaction = cookieValue(response.get('Set-Cookie'), 'vx_login');
  return { response, location, transaction, state: location.searchParams.get('state') ?? '' };
}

/** The provider's redirect back, with the browser's transaction cookie. */
function callback(app: TestApp, query: Record<string, string>, transaction: string | undefined) {
  const req = request(app).get(`/api/auth/callback/oidc?${new URLSearchParams(query).toString()}`);
  return transaction === undefined ? req : req.set('Cookie', transaction);
}

async function signIn(app: TestApp, query = '') {
  const { state, transaction } = await startLogin(app, query);
  const response = await callback(app, { code: CODE, state }, transaction).expect(302);
  return { response, session: cookieValue(response.get('Set-Cookie'), 'vx_session') };
}

async function me(app: TestApp, session?: string) {
  const req = request(app).get('/api/me');
  const response = await (session === undefined ? req : req.set('Cookie', session)).expect(200);
  return MeResponseSchema.parse(response.body);
}

describe('GET /api/auth/providers', () => {
  it('lists the configured providers and the dev login in dev mode', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/auth/providers').expect(200);

    expect(AuthProvidersResponseSchema.parse(response.body).providers).toEqual([
      { id: 'oidc', label: 'IdP' },
      { id: 'dev', label: 'Dev login' },
    ]);
  });

  it('lists no dev login in OIDC mode', async () => {
    const { app } = createTestApp({ mode: 'oidc' });

    const response = await request(app).get('/api/auth/providers').expect(200);

    expect(AuthProvidersResponseSchema.parse(response.body).providers).toEqual([
      { id: 'oidc', label: 'IdP' },
    ]);
  });
});

describe('GET /api/auth/login/:provider', () => {
  it('redirects to the provider with state, nonce and an S256 PKCE challenge', async () => {
    const { app } = createTestApp();

    const { location, response } = await startLogin(app);

    expect(location.origin).toBe('https://idp.example.com');
    expect(location.searchParams.get('state')).toMatch(/^[\w-]{20,}$/);
    expect(location.searchParams.get('nonce')).toMatch(/^[\w-]{20,}$/);
    // base64url of a SHA-256 digest: 43 characters.
    expect(location.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    const header = response.get('Set-Cookie')?.find((cookie) => cookie.startsWith('vx_login='));
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Lax/i);
    expect(header).toMatch(/Max-Age=540/i);
  });

  it.each([
    ['signup', 'signup'],
    ['login', null],
    ['something else', null],
  ])('with intent=%s asks the IdP for screen_hint=%s', async (intent, screenHint) => {
    const { app } = createTestApp();

    const { location } = await startLogin(app, `?intent=${intent}&returnTo=%2Fjobs`);

    expect(location.searchParams.get('screen_hint')).toBe(screenHint);
  });

  it('starts a new state for every sign-in', async () => {
    const { app } = createTestApp();

    const first = await startLogin(app);
    const second = await startLogin(app);

    expect(first.state).not.toBe(second.state);
  });

  it('sends an unknown provider back to the login page', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/auth/login/facebook').expect(302);

    expect(response.get('Location')).toBe('/login?error=AUTH_FAILED');
  });

  it('sends the user back to the login page when the provider is unreachable', async () => {
    const { app } = createTestApp({ providers: [createFakeProvider({}, { unavailable: true })] });

    const response = await request(app).get('/api/auth/login/oidc').expect(302);

    expect(response.get('Location')).toBe('/login?error=AUTH_FAILED');
    expect(cookieValue(response.get('Set-Cookie'), 'vx_login')).toBeUndefined();
  });
});

describe('GET /api/auth/callback/:provider', () => {
  it('signs the user in and returns to the page they came from', async () => {
    const { app } = createTestApp();

    const { response, session } = await signIn(app, '?returnTo=%2Fjobs%3Ftab%3Dresult');

    expect(response.get('Location')).toBe('/jobs?tab=result');
    expect(session).toBeDefined();
    // The transaction is used up.
    expect(response.get('Set-Cookie')).toContainEqual(
      expect.stringMatching(/^vx_login=;.*Max-Age=0/i),
    );
    expect((await me(app, session)).user).toEqual({
      id: 'oidc:583231',
      provider: 'oidc',
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      avatarUrl: 'https://avatars.example.com/u/583231',
      role: 'user',
      allowed: true,
    });
  });

  it.each(['//evil.com', 'https://evil.com/', '/\\evil.com'])(
    'returns to / instead of %s',
    async (returnTo) => {
      const { app } = createTestApp();

      const { response } = await signIn(app, `?returnTo=${encodeURIComponent(returnTo)}`);

      expect(response.get('Location')).toBe('/');
    },
  );

  it.each([
    ['a wrong state', (state: string) => ({ code: CODE, state: `${state}x` })],
    ['the user denied consent', (state: string) => ({ error: 'access_denied', state })],
  ])('refuses %s without a session', async (_case, query) => {
    const { app } = createTestApp();
    const { state, transaction } = await startLogin(app);

    const response = await callback(app, query(state), transaction).expect(302);

    expect(response.get('Location')).toBe('/login?error=AUTH_FAILED');
    expect(cookieValue(response.get('Set-Cookie'), 'vx_session')).toBeUndefined();
  });

  it('refuses a callback without a sign-in in progress', async () => {
    const { app } = createTestApp();
    const { state } = await startLogin(app);

    const response = await callback(app, { code: CODE, state }, undefined).expect(302);

    expect(response.get('Location')).toBe('/login?error=AUTH_FAILED');
  });

  it('refuses a callback to another provider than the sign-in started with', async () => {
    // Only one external provider exists today; the cast stands in for a second one.
    const other = { ...createFakeProvider(), id: 'other' as ExternalProviderId, label: 'Other' };
    const { app } = createTestApp({ providers: [createFakeProvider(), other] });
    const { state, transaction } = await startLogin(app);

    const response = await request(app)
      .get(`/api/auth/callback/other?code=${CODE}&state=${state}`)
      .set('Cookie', transaction ?? '')
      .expect(302);

    expect(response.get('Location')).toBe('/login?error=AUTH_FAILED');
  });

  it('gives an unverified email no session and says why', async () => {
    const { app, log } = createTestApp({
      providers: [createFakeProvider({ emailVerified: false })],
    });

    const { response, session } = await signIn(app);

    expect(response.get('Location')).toBe('/login?error=EMAIL_NOT_VERIFIED');
    expect(session).toBeUndefined();
    expect(log()).toContain('"reason":"email_not_verified"');
  });

  it('refuses a provider error, such as an id_token without an email', async () => {
    const provider = createFakeProvider();
    provider.handleCallback = () => Promise.reject(new MissingClaimError('email'));
    const { app, log } = createTestApp({ providers: [provider] });

    const { response, session } = await signIn(app);

    expect(response.get('Location')).toBe('/login?error=AUTH_FAILED');
    expect(session).toBeUndefined();
    expect(log()).toContain('"errorCode":"MISSING_EMAIL"');
  });

  it.each([
    ['an allowed email', { allowedEmails: ['ada@example.com'] }, { role: 'user', allowed: true }],
    [
      'an allowed domain',
      { allowedEmailDomains: ['example.com'] },
      { role: 'user', allowed: true },
    ],
    ['an admin', { adminEmails: ['ada@example.com'] }, { role: 'admin', allowed: true }],
    ['someone not on the lists', {}, { role: 'user', allowed: false }],
  ])('signs in %s', async (_case, lists, expected) => {
    const access = createTestAccess({
      allowedEmails: [],
      allowedEmailDomains: [],
      adminEmails: [],
      ...lists,
    });
    const { app } = createTestApp({ access });

    const { response, session } = await signIn(app, '?returnTo=%2Fjobs');

    // Not allowed still ends signed in, on the page they asked for: the SPA explains.
    expect(response.get('Location')).toBe('/jobs');
    expect((await me(app, session)).user).toMatchObject(expected);
  });

  it('logs the sign-in without the code, the state or the cookies', async () => {
    const { app, log } = createTestApp();
    const { state } = await startLogin(app);

    await signIn(app);
    await callback(app, { code: CODE, state: 'forged' }, undefined);

    expect(log()).toContain('Login succeeded');
    expect(log()).toContain('"reason":"no_transaction"');
    expect(log()).not.toContain(CODE);
    expect(log()).not.toContain(state);
  });
});

describe('POST /api/auth/logout', () => {
  async function logout(app: TestApp, session?: string) {
    const req = request(app).post('/api/auth/logout').set('Origin', TEST_APP_ORIGIN);
    const response = await (session === undefined ? req : req.set('Cookie', session)).expect(200);
    return { response, redirectTo: LogoutResponseSchema.parse(response.body).redirectTo };
  }

  it('clears our cookie and sends the browser to end the IdP session too', async () => {
    const { app, log } = createTestApp();
    const { session } = await signIn(app);

    const { response, redirectTo } = await logout(app, session);

    expect(response.get('Set-Cookie')).toContainEqual(
      expect.stringMatching(/^vx_session=;.*Max-Age=0/i),
    );
    const url = new URL(redirectTo);
    expect(`${url.origin}${url.pathname}`).toBe('https://idp.example.com/logout');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      post_logout_redirect_uri: `${TEST_APP_ORIGIN}/login`,
      logout_hint: IDP_SESSION_ID,
    });
    expect(log()).toContain('"idpLogout":true');
    expect(log()).not.toContain(IDP_SESSION_ID);
  });

  it('ends the IdP session without a hint when the IdP sent no sid', async () => {
    const withSid = createFakeProvider();
    const provider: AuthProvider = {
      ...withSid,
      handleCallback: async (currentUrl, checks) => {
        const { sessionId: _sessionId, ...identity } = await withSid.handleCallback(
          currentUrl,
          checks,
        );
        return identity;
      },
    };
    const { app } = createTestApp({ providers: [provider] });
    const { session } = await signIn(app);

    const { redirectTo } = await logout(app, session);

    expect(new URL(redirectTo).searchParams.has('logout_hint')).toBe(false);
  });

  it.each([
    ['has no logout endpoint', 'none'],
    ['is unreachable', 'unavailable'],
  ] as const)('signs out locally when the IdP %s', async (_case, logoutSupport) => {
    const { app } = createTestApp({
      providers: [createFakeProvider({}, { logout: logoutSupport })],
    });
    const { session } = await signIn(app);

    const { response, redirectTo } = await logout(app, session);

    expect(redirectTo).toBe('/login');
    expect(response.get('Set-Cookie')).toContainEqual(
      expect.stringMatching(/^vx_session=;.*Max-Age=0/i),
    );
  });

  it('sends a dev-login user, or nobody, straight to the login page', async () => {
    const { app } = createTestApp();
    const devLogin = await request(app)
      .post('/api/auth/dev-login')
      .set('Origin', TEST_APP_ORIGIN)
      .send({ email: 'ada@example.com', name: 'Ada' })
      .expect(200);
    const devSession = cookieValue(devLogin.get('Set-Cookie'), 'vx_session');

    expect((await logout(app, devSession)).redirectTo).toBe('/login');
    expect((await logout(app)).redirectTo).toBe('/login');
  });

  it('is refused from another origin, so a foreign page cannot sign the user out', async () => {
    const { app } = createTestApp();

    await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'https://evil.example.com')
      .expect(403);
  });
});

describe('GET /api/me', () => {
  it('answers nobody for an anonymous visitor', async () => {
    const { app } = createTestApp();

    expect(await me(app)).toEqual({ user: null });
  });

  it.each([
    ['an allowed user', { allowedEmails: ['ada@example.com'] }, { dailyLimitMin: 1000 }],
    [
      'an admin, without a personal limit',
      { adminEmails: ['ada@example.com'] },
      { dailyLimitMin: null },
    ],
  ])('includes today’s minutes for %s', async (_case, lists, expected) => {
    const access = createTestAccess({
      allowedEmails: [],
      allowedEmailDomains: [],
      adminEmails: [],
      ...lists,
    });
    const { app } = createTestApp({ access });
    const { session } = await signIn(app);

    expect((await me(app, session)).quota).toMatchObject({ ...expected, usedTodayMin: 0 });
  });

  it('includes no minutes for a user who is not allowed', async () => {
    const access = createTestAccess({
      allowedEmails: [],
      allowedEmailDomains: [],
      adminEmails: [],
    });
    const { app } = createTestApp({ access });
    const { session } = await signIn(app);

    expect(await me(app, session)).not.toHaveProperty('quota');
  });

  it('applies the current allowlist, not the one the session was issued under', async () => {
    const { app: before } = createTestApp();
    const { session } = await signIn(before);
    // Same secret, Ada removed from the list — as after a config change and a restart.
    const { app: after } = createTestApp({
      access: createTestAccess({ allowedEmails: [], allowedEmailDomains: [], adminEmails: [] }),
    });

    expect((await me(before, session)).user?.allowed).toBe(true);
    expect((await me(after, session)).user?.allowed).toBe(false);
  });
});
