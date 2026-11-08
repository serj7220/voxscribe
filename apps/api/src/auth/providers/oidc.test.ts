import { calculatePKCECodeChallenge } from 'openid-client';
import { describe, expect, it } from 'vitest';

import {
  type ClaimOverrides,
  createFakeIssuer,
  FAKE_CLIENT_ID,
  FAKE_CLIENT_SECRET,
  FAKE_ISSUER,
  type FakeIssuerOptions,
} from '../../test/fake-oidc-issuer';
import { createOidcProvider, MissingClaimError, type OidcProviderOptions } from './oidc';

// Real openid-client against a fake IdP (see `createFakeIssuer`): what is tested here is
// actually validated by the library, not assumed.

const REDIRECT_URI = 'http://localhost:5173/api/auth/callback/oidc';
const CHECKS = { state: 'state-1', nonce: 'nonce-2', codeVerifier: 'v'.repeat(43) };

function setup(
  issuerOptions: FakeIssuerOptions = {},
  overrides: Partial<OidcProviderOptions> = {},
) {
  const idp = createFakeIssuer(issuerOptions);
  const provider = createOidcProvider({
    label: 'Auth0',
    issuer: new URL(idp.issuer),
    clientId: FAKE_CLIENT_ID,
    clientSecret: FAKE_CLIENT_SECRET,
    redirectUri: REDIRECT_URI,
    fetch: idp.fetch,
    ...overrides,
  });

  const authorize = async (extraParams?: Record<string, string>) =>
    provider.createAuthorizationUrl(
      {
        state: CHECKS.state,
        nonce: CHECKS.nonce,
        codeChallenge: await calculatePKCECodeChallenge(CHECKS.codeVerifier),
      },
      extraParams,
    );

  /** A whole sign-in: authorization URL → the IdP's redirect back → our callback. */
  const signIn = async ({
    checks = CHECKS,
    ...response
  }: { claims?: ClaimOverrides; iss?: string; checks?: typeof CHECKS } = {}) => {
    const query = idp.signIn(await authorize(), response);
    return provider.handleCallback(new URL(`${REDIRECT_URI}?${query.toString()}`), checks);
  };

  return { idp, provider, authorize, signIn };
}

/** openid-client's message is generic ("invalid response encountered"); the reason is in `cause`. */
const rejectedFor = (reason: RegExp) => ({
  // An asymmetric matcher is typed `any`.
  cause: { message: expect.stringMatching(reason) as unknown },
});

describe('OIDC provider', () => {
  it('discovers the issuer on the first sign-in, not before, and only once', async () => {
    const { idp, authorize } = setup();
    expect(idp.requests).toEqual([]);

    await authorize();
    await authorize();

    expect(idp.requests).toEqual([`${FAKE_ISSUER}.well-known/openid-configuration`]);
  });

  it('retries discovery after a failure', async () => {
    const idp = createFakeIssuer();
    let offline = true;
    const { authorize } = setup(
      {},
      {
        fetch: (url, options) => {
          if (offline) {
            offline = false;
            return Promise.reject(new TypeError('fetch failed'));
          }
          return idp.fetch(url, options);
        },
      },
    );

    await expect(authorize()).rejects.toThrow();
    await expect(authorize()).resolves.toBeInstanceOf(URL);
  });

  it('refuses a discovery document of another issuer', async () => {
    // A path issuer with and without the trailing slash are two different identifiers.
    const { authorize } = setup({
      issuer: 'https://idp.example.com/tenant',
      discoveredIssuer: 'https://idp.example.com/tenant/',
    });

    await expect(authorize()).rejects.toMatchObject({
      code: 'OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED',
    });
  });

  it('sends the code flow with PKCE, state, nonce and the openid email profile scope', async () => {
    const { idp, authorize } = setup();

    const url = await authorize();

    expect(`${url.origin}${url.pathname}`).toBe(idp.metadata.authorization_endpoint);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: FAKE_CLIENT_ID,
      response_type: 'code',
      redirect_uri: REDIRECT_URI,
      scope: 'openid email profile',
      state: CHECKS.state,
      nonce: CHECKS.nonce,
      code_challenge: await calculatePKCECodeChallenge(CHECKS.codeVerifier),
      code_challenge_method: 'S256',
    });
  });

  it('adds extra parameters, but never lets them replace ours', async () => {
    const { authorize } = setup();

    const url = await authorize({
      screen_hint: 'signup',
      state: 'evil',
      redirect_uri: 'https://x',
    });

    expect(url.searchParams.get('screen_hint')).toBe('signup');
    expect(url.searchParams.get('state')).toBe(CHECKS.state);
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
  });

  it('signs in and maps the standard claims, the IdP session id included', async () => {
    const { signIn } = setup();

    const identity = await signIn({
      claims: {
        name: 'Ada Lovelace',
        picture: 'https://s.gravatar.com/avatar/ada',
        sid: 'idp-session-1',
      },
    });

    expect(identity).toEqual({
      provider: 'oidc',
      subject: 'auth0|ada',
      email: 'ada@example.com',
      emailVerified: true,
      name: 'Ada Lovelace',
      avatarUrl: 'https://s.gravatar.com/avatar/ada',
      sessionId: 'idp-session-1',
    });
  });

  it('falls back to the email for the name and drops a non-https picture', async () => {
    const { signIn } = setup();

    const identity = await signIn({ claims: { picture: 'http://example.com/a.png' } });

    expect(identity.name).toBe('ada@example.com');
    expect(identity).not.toHaveProperty('avatarUrl');
    expect(identity).not.toHaveProperty('sessionId');
  });

  it.each([
    ['false', false],
    ['the string "true"', 'true'],
    ['missing', undefined],
  ])('treats email_verified %s as unverified', async (_case, emailVerified) => {
    const { signIn } = setup();

    const identity = await signIn({ claims: { email_verified: emailVerified } });

    expect(identity.emailVerified).toBe(false);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
  ])('refuses an id_token whose email is %s', async (_case, email) => {
    const { signIn } = setup();

    const error: unknown = await signIn({ claims: { email } }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(MissingClaimError);
    expect(error).toMatchObject({ code: 'MISSING_EMAIL' });
  });

  it.each([
    ['from another issuer', { iss: 'https://evil.example.com/' }, /"iss"/],
    ['for another client', { aud: 'another-client' }, /"aud"/],
    ['with another nonce', { nonce: 'replayed-nonce' }, /"nonce"/],
    ['that has expired', { exp: Math.floor(Date.now() / 1000) - 3600 }, /"exp"/],
  ])('refuses an id_token %s', async (_case, claims, reason) => {
    const { signIn } = setup();

    await expect(signIn({ claims })).rejects.toMatchObject(rejectedFor(reason));
  });

  it('refuses a callback whose iss parameter names another issuer (RFC 9207)', async () => {
    const { signIn } = setup();

    await expect(signIn({ iss: 'https://evil.example.com/' })).rejects.toMatchObject(
      rejectedFor(/"iss" \(issuer\) response parameter/),
    );
  });

  it('accepts a callback whose iss parameter is the issuer', async () => {
    const { signIn } = setup();

    await expect(signIn({ iss: FAKE_ISSUER })).resolves.toMatchObject({ subject: 'auth0|ada' });
  });

  it('refuses a callback with another state', async () => {
    const { signIn } = setup();

    await expect(signIn({ checks: { ...CHECKS, state: 'another-state' } })).rejects.toMatchObject(
      rejectedFor(/"state"/),
    );
  });

  it('refuses a code exchange with another PKCE verifier', async () => {
    const { signIn } = setup();

    // The fake IdP checks the verifier against the challenge, as a real one does.
    await expect(
      signIn({ checks: { ...CHECKS, codeVerifier: 'w'.repeat(43) } }),
    ).rejects.toMatchObject({ code: 'OAUTH_RESPONSE_BODY_ERROR', error: 'invalid_grant' });
  });
});

describe('OIDC provider logout', () => {
  const POST_LOGOUT = 'http://localhost:5173/login';

  it('ends the IdP session named by the sid, back to our login page', async () => {
    const { idp, provider } = setup();

    const url = await provider.createLogoutUrl({
      sessionId: 'idp-session-1',
      postLogoutRedirectUri: POST_LOGOUT,
    });

    expect(url?.href.split('?')[0]).toBe(idp.metadata.end_session_endpoint);
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      client_id: FAKE_CLIENT_ID,
      post_logout_redirect_uri: POST_LOGOUT,
      logout_hint: 'idp-session-1',
    });
  });

  it('still ends the IdP session without a sid (the IdP may ask to confirm)', async () => {
    const { provider } = setup();

    const url = await provider.createLogoutUrl({ postLogoutRedirectUri: POST_LOGOUT });

    expect(url?.searchParams.has('logout_hint')).toBe(false);
    expect(url?.searchParams.get('client_id')).toBe(FAKE_CLIENT_ID);
  });

  it('has no logout URL when the IdP has no end_session_endpoint', async () => {
    const { provider } = setup({ endSession: false });

    await expect(provider.createLogoutUrl({ postLogoutRedirectUri: POST_LOGOUT })).resolves.toBe(
      undefined,
    );
  });
});
