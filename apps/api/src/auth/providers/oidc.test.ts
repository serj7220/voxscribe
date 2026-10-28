import * as client from 'openid-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createGoogleProvider } from './google';
import { createMicrosoftProvider } from './microsoft';

// The id_token's signature, issuer, audience and nonce are checked by openid-client (certified);
// these tests cover what we do around it: discovery, the parameters we send, the claim mapping.
vi.mock('openid-client', async (importOriginal) => {
  const actual = await importOriginal<typeof client>();
  return {
    ...actual,
    discovery: vi.fn(),
    buildAuthorizationUrl: vi.fn(),
    authorizationCodeGrant: vi.fn(),
  };
});

const CONFIG = { fake: 'configuration' } as unknown as client.Configuration;
const CHECKS = { state: 'state-1', nonce: 'nonce-2', codeVerifier: 'verifier-3' };
const CALLBACK = new URL('http://localhost:5173/api/auth/callback/x?code=c&state=state-1');

function givenClaims(claims: Record<string, unknown>) {
  vi.mocked(client.authorizationCodeGrant).mockResolvedValue({
    claims: () => ({ sub: 'subject-1', ...claims }),
  } as unknown as Awaited<ReturnType<typeof client.authorizationCodeGrant>>);
}

const google = () =>
  createGoogleProvider({
    clientId: 'g-id',
    clientSecret: 'g-secret',
    redirectUri: 'http://cb/google',
  });

afterEach(() => {
  vi.clearAllMocks();
});

describe('OIDC providers', () => {
  it('discovers the issuer on the first sign-in and reuses it', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    vi.mocked(client.buildAuthorizationUrl).mockReturnValue(
      new URL('https://accounts.google.com/x'),
    );
    const provider = google();
    expect(client.discovery).not.toHaveBeenCalled();

    await provider.createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' });
    await provider.createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' });

    expect(client.discovery).toHaveBeenCalledTimes(1);
    expect(client.discovery).toHaveBeenCalledWith(
      new URL('https://accounts.google.com'),
      'g-id',
      'g-secret',
    );
  });

  it('retries discovery after a failure', async () => {
    vi.mocked(client.discovery)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(CONFIG);
    vi.mocked(client.buildAuthorizationUrl).mockReturnValue(
      new URL('https://accounts.google.com/x'),
    );
    const provider = google();

    await expect(
      provider.createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' }),
    ).rejects.toThrow('offline');
    await provider.createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' });

    expect(client.discovery).toHaveBeenCalledTimes(2);
  });

  it('asks for openid, email and profile with state, nonce and an S256 challenge', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    vi.mocked(client.buildAuthorizationUrl).mockReturnValue(
      new URL('https://accounts.google.com/x'),
    );

    await google().createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' });

    expect(client.buildAuthorizationUrl).toHaveBeenCalledWith(CONFIG, {
      redirect_uri: 'http://cb/google',
      scope: 'openid email profile',
      state: 's',
      nonce: 'n',
      code_challenge: 'c',
      code_challenge_method: 'S256',
    });
  });

  it('checks state, nonce and PKCE in the code exchange', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    givenClaims({ email: 'ada@gmail.com', email_verified: true });

    await google().handleCallback(CALLBACK, CHECKS);

    expect(client.authorizationCodeGrant).toHaveBeenCalledWith(CONFIG, CALLBACK, {
      expectedState: 'state-1',
      expectedNonce: 'nonce-2',
      pkceCodeVerifier: 'verifier-3',
    });
  });
});

describe('Google provider', () => {
  it('maps the claims', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    givenClaims({
      email: 'ada@gmail.com',
      email_verified: true,
      name: 'Ada Lovelace',
      picture: 'https://lh3.googleusercontent.com/a/x',
    });

    expect(await google().handleCallback(CALLBACK, CHECKS)).toEqual({
      provider: 'google',
      subject: 'subject-1',
      email: 'ada@gmail.com',
      emailVerified: true,
      name: 'Ada Lovelace',
      avatarUrl: 'https://lh3.googleusercontent.com/a/x',
    });
  });

  it.each([
    ['false', false],
    ['the string "true"', 'true'],
    ['missing', undefined],
  ])('treats email_verified %s as unverified', async (_case, emailVerified) => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    givenClaims({ email: 'ada@gmail.com', email_verified: emailVerified });

    expect((await google().handleCallback(CALLBACK, CHECKS)).emailVerified).toBe(false);
  });

  it('drops a non-https picture and falls back to the email for the name', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    givenClaims({ email: 'ada@gmail.com', email_verified: true, picture: 'http://x/a.png' });

    const identity = await google().handleCallback(CALLBACK, CHECKS);

    expect(identity.name).toBe('ada@gmail.com');
    expect(identity).not.toHaveProperty('avatarUrl');
  });
});

describe('Microsoft provider', () => {
  const microsoft = (tenant = 'common') =>
    createMicrosoftProvider({
      clientId: 'm-id',
      clientSecret: 'm-secret',
      redirectUri: 'http://cb/microsoft',
      tenant,
    });

  it.each(['common', 'consumers', 'contoso.onmicrosoft.com'])(
    'discovers the v2.0 issuer of the %s tenant',
    async (tenant) => {
      vi.mocked(client.discovery).mockResolvedValue(CONFIG);
      vi.mocked(client.buildAuthorizationUrl).mockReturnValue(
        new URL('https://login.microsoftonline.com/x'),
      );

      await microsoft(tenant).createAuthorizationUrl({
        state: 's',
        nonce: 'n',
        codeChallenge: 'c',
      });

      expect(client.discovery).toHaveBeenCalledWith(
        new URL(`https://login.microsoftonline.com/${tenant}/v2.0`),
        'm-id',
        'm-secret',
      );
    },
  );

  it('trusts the email only with xms_edov', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    givenClaims({ email: 'ada@contoso.com', xms_edov: true, name: 'Ada' });

    expect(await microsoft().handleCallback(CALLBACK, CHECKS)).toEqual({
      provider: 'microsoft',
      subject: 'subject-1',
      email: 'ada@contoso.com',
      emailVerified: true,
      name: 'Ada',
    });
  });

  it.each([
    ['missing', undefined],
    ['false', false],
  ])('treats a %s xms_edov as unverified', async (_case, edov) => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    givenClaims({ email: 'ada@contoso.com', xms_edov: edov });

    expect((await microsoft().handleCallback(CALLBACK, CHECKS)).emailVerified).toBe(false);
  });

  it('falls back to preferred_username for the name', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    givenClaims({
      email: 'ada@contoso.com',
      xms_edov: true,
      preferred_username: 'ada@contoso.com',
    });

    expect((await microsoft().handleCallback(CALLBACK, CHECKS)).name).toBe('ada@contoso.com');
  });
});
