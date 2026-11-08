import * as client from 'openid-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createOidcProvider } from './oidc';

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

const ISSUER = new URL('https://idp.example.com/');

const oidc = () =>
  createOidcProvider({
    id: 'oidc',
    label: 'IdP',
    issuer: ISSUER,
    clientId: 'client-id',
    clientSecret: 'client-secret',
    redirectUri: 'http://cb/oidc',
    toIdentity: (claims) => ({
      provider: 'oidc',
      subject: claims.sub,
      email: 'ada@example.com',
      emailVerified: true,
      name: 'Ada',
    }),
  });

afterEach(() => {
  vi.clearAllMocks();
});

describe('OIDC provider', () => {
  it('discovers the issuer on the first sign-in and reuses it', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    vi.mocked(client.buildAuthorizationUrl).mockReturnValue(
      new URL('https://idp.example.com/authorize'),
    );
    const provider = oidc();
    expect(client.discovery).not.toHaveBeenCalled();

    await provider.createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' });
    await provider.createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' });

    expect(client.discovery).toHaveBeenCalledTimes(1);
    expect(client.discovery).toHaveBeenCalledWith(ISSUER, 'client-id', 'client-secret');
  });

  it('retries discovery after a failure', async () => {
    vi.mocked(client.discovery)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(CONFIG);
    vi.mocked(client.buildAuthorizationUrl).mockReturnValue(
      new URL('https://idp.example.com/authorize'),
    );
    const provider = oidc();

    await expect(
      provider.createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' }),
    ).rejects.toThrow('offline');
    await provider.createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' });

    expect(client.discovery).toHaveBeenCalledTimes(2);
  });

  it('asks for openid, email and profile with state, nonce and an S256 challenge', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    vi.mocked(client.buildAuthorizationUrl).mockReturnValue(
      new URL('https://idp.example.com/authorize'),
    );

    await oidc().createAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' });

    expect(client.buildAuthorizationUrl).toHaveBeenCalledWith(CONFIG, {
      redirect_uri: 'http://cb/oidc',
      scope: 'openid email profile',
      state: 's',
      nonce: 'n',
      code_challenge: 'c',
      code_challenge_method: 'S256',
    });
  });

  it('checks state, nonce and PKCE in the code exchange', async () => {
    vi.mocked(client.discovery).mockResolvedValue(CONFIG);
    givenClaims({});

    await oidc().handleCallback(CALLBACK, CHECKS);

    expect(client.authorizationCodeGrant).toHaveBeenCalledWith(CONFIG, CALLBACK, {
      expectedState: 'state-1',
      expectedNonce: 'nonce-2',
      pkceCodeVerifier: 'verifier-3',
    });
  });
});
