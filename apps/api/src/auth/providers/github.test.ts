import { describe, expect, it, vi } from 'vitest';

import { createGitHubProvider } from './github';

const REDIRECT_URI = 'http://localhost:5173/api/auth/callback/github';
const CHECKS = { state: 'state-123', nonce: 'unused', codeVerifier: 'verifier-456' };

interface FakeGitHub {
  emails?: unknown;
  user?: unknown;
  token?: unknown;
}

const urlOf = (input: string | URL | Request) =>
  input instanceof Request ? input.url : input.toString();

/** GitHub's token endpoint and API; a new `Response` per call — a body can be read once. */
function createFakeFetch({ emails, user, token }: FakeGitHub = {}) {
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  return vi.fn((input: string | URL | Request, _init?: RequestInit) => {
    const url = urlOf(input);
    if (url === 'https://github.com/login/oauth/access_token') {
      return Promise.resolve(
        json(
          token ?? {
            access_token: 'gho_test',
            token_type: 'bearer',
            scope: 'read:user,user:email',
          },
        ),
      );
    }
    if (url === 'https://api.github.com/user') {
      return Promise.resolve(
        json(
          user ?? {
            id: 583231,
            login: 'octocat',
            name: null,
            avatar_url: 'https://avatars.githubusercontent.com/u/583231',
          },
        ),
      );
    }
    if (url === 'https://api.github.com/user/emails') {
      return Promise.resolve(
        json(
          emails ?? [
            { email: 'public@example.com', primary: false, verified: true },
            { email: 'octo@example.com', primary: true, verified: true },
          ],
        ),
      );
    }
    return Promise.resolve(new Response('not found', { status: 404 }));
  });
}

function createProvider(fake: FakeGitHub = {}) {
  const fetch = createFakeFetch(fake);
  const provider = createGitHubProvider({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    redirectUri: REDIRECT_URI,
    fetch,
  });
  return { provider, fetch };
}

const callbackUrl = (query: string) => new URL(`${REDIRECT_URI}?${query}`);

describe('GitHub provider', () => {
  it('sends the user to GitHub with PKCE and state, and no nonce', async () => {
    const { provider } = createProvider();

    const url = await provider.createAuthorizationUrl({
      state: CHECKS.state,
      nonce: 'n',
      codeChallenge: 'challenge',
    });

    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/login/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client-id',
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'read:user user:email',
      state: CHECKS.state,
      code_challenge: 'challenge',
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
  });

  it('exchanges the code with the verifier and reads the verified primary email', async () => {
    const { provider, fetch } = createProvider();

    const identity = await provider.handleCallback(callbackUrl('code=abc&state=state-123'), CHECKS);

    expect(identity).toEqual({
      provider: 'github',
      subject: '583231',
      email: 'octo@example.com',
      emailVerified: true,
      // No display name on the profile → the login.
      name: 'octocat',
      avatarUrl: 'https://avatars.githubusercontent.com/u/583231',
    });
    const tokenCall = fetch.mock.calls.find(([url]) => urlOf(url).includes('access_token'));
    const body = tokenCall?.[1]?.body;
    expect(body).toBeInstanceOf(URLSearchParams);
    const params = body as URLSearchParams;
    expect(params.get('code')).toBe('abc');
    expect(params.get('code_verifier')).toBe('verifier-456');
    expect(params.get('redirect_uri')).toBe(REDIRECT_URI);
    const apiCall = fetch.mock.calls.find(([url]) => urlOf(url).endsWith('/user'));
    expect(new Headers(apiCall?.[1]?.headers).get('Authorization')).toBe('Bearer gho_test');
  });

  it('reports an unverified primary email as unverified', async () => {
    const { provider } = createProvider({
      emails: [
        { email: 'verified@example.com', primary: false, verified: true },
        { email: 'primary@example.com', primary: true, verified: false },
      ],
    });

    const identity = await provider.handleCallback(callbackUrl('code=abc&state=state-123'), CHECKS);

    expect(identity).toMatchObject({ email: 'primary@example.com', emailVerified: false });
  });

  it('refuses a callback with another state before calling GitHub', async () => {
    const { provider, fetch } = createProvider();

    await expect(
      provider.handleCallback(callbackUrl('code=abc&state=forged'), CHECKS),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails when the user denied access', async () => {
    const { provider } = createProvider();

    await expect(
      provider.handleCallback(callbackUrl('error=access_denied&state=state-123'), CHECKS),
    ).rejects.toMatchObject({ error: 'access_denied' });
  });

  it('fails when GitHub refuses the code', async () => {
    const { provider } = createProvider({ token: { error: 'bad_verification_code' } });

    await expect(
      provider.handleCallback(callbackUrl('code=abc&state=state-123'), CHECKS),
    ).rejects.toThrow();
  });
});
