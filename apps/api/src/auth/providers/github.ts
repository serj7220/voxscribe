import * as client from 'openid-client';
import { z } from 'zod';

import type { AuthProvider } from './types';

const GITHUB_API = 'https://api.github.com';

/** GitHub's documented server metadata — it has no discovery document. */
const SERVER_METADATA: client.ServerMetadata = {
  issuer: 'https://github.com',
  authorization_endpoint: 'https://github.com/login/oauth/authorize',
  token_endpoint: 'https://github.com/login/oauth/access_token',
};

const GitHubUserSchema = z.object({
  id: z.number().int(),
  login: z.string().min(1),
  name: z.string().nullable(),
  avatar_url: z.string(),
});

const GitHubEmailsSchema = z.array(
  z.object({ email: z.string(), primary: z.boolean(), verified: z.boolean() }),
);

export interface GitHubProviderOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Tests inject a fake; used for the token exchange and the API calls. */
  fetch?: typeof fetch;
}

/**
 * GitHub is OAuth 2.0, not OpenID Connect: no id_token, so no nonce and no signed identity.
 * The identity comes from the API with the access token right after the exchange — the profile
 * (`GET /user`) and the primary email with its verification flag (`GET /user/emails`; the
 * profile's `email` is only the public one, often empty). PKCE and state still protect the flow.
 */
export function createGitHubProvider({
  clientId,
  clientSecret,
  redirectUri,
  fetch: fetchImpl = fetch,
}: GitHubProviderOptions): AuthProvider {
  const configuration = new client.Configuration(SERVER_METADATA, clientId, clientSecret);
  // openid-client may pass `body: undefined`, which `RequestInit` doesn't allow as a type.
  configuration[client.customFetch] = (url, { body, ...options }) =>
    fetchImpl(url, { ...options, ...(body !== undefined && { body }) });

  const api = async (path: string, accessToken: string): Promise<unknown> => {
    const response = await fetchImpl(`${GITHUB_API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': 'VoxScribe',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!response.ok) {
      throw new Error(`GitHub API ${path} answered ${String(response.status)}`);
    }
    return response.json();
  };

  return {
    id: 'github',
    label: 'GitHub',

    createAuthorizationUrl({ state, codeChallenge }) {
      // No nonce: it lives in an id_token, which GitHub doesn't issue.
      return Promise.resolve(
        client.buildAuthorizationUrl(configuration, {
          redirect_uri: redirectUri,
          scope: 'read:user user:email',
          state,
          code_challenge: codeChallenge,
          code_challenge_method: 'S256',
          // Show GitHub's account picker: on a shared browser, pick who signs in, not whoever
          // happens to be signed in to GitHub.
          prompt: 'select_account',
        }),
      );
    },

    async handleCallback(currentUrl, { state, codeVerifier }) {
      const tokens = await client.authorizationCodeGrant(configuration, currentUrl, {
        expectedState: state,
        pkceCodeVerifier: codeVerifier,
      });
      const [user, emails] = await Promise.all([
        api('/user', tokens.access_token).then((body) => GitHubUserSchema.parse(body)),
        api('/user/emails', tokens.access_token).then((body) => GitHubEmailsSchema.parse(body)),
      ]);
      const primary = emails.find((entry) => entry.primary);
      return {
        provider: 'github',
        // The numeric id: a login can be renamed and then taken by someone else.
        subject: String(user.id),
        email: primary?.email ?? '',
        emailVerified: primary?.verified === true,
        name: user.name ?? user.login,
        ...(user.avatar_url.startsWith('https://') && { avatarUrl: user.avatar_url }),
      };
    },
  };
}
