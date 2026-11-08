import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';

import type { CustomFetch } from 'openid-client';

export const FAKE_ISSUER = 'https://idp.example.com/';
export const FAKE_CLIENT_ID = 'client-id';
export const FAKE_CLIENT_SECRET = 'client-secret';

export interface FakeIssuerOptions {
  issuer?: string;
  /** The `issuer` the discovery document states — differs from `issuer` to test the check. */
  discoveredIssuer?: string;
  /** Whether discovery lists an `end_session_endpoint` (RP-initiated logout). Default `true`. */
  endSession?: boolean;
}

/** `undefined` removes a default claim. */
export type ClaimOverrides = Record<string, unknown>;

interface PendingCode {
  nonce: string;
  redirectUri: string;
  codeChallenge: string;
  claims: ClaimOverrides;
}

/**
 * An OpenID Connect provider in memory, served through openid-client's `customFetch`: discovery,
 * JWKS and a token endpoint that checks the code, PKCE, redirect URI and client secret, then
 * signs an RS256 id_token. The real library validates it — nothing about the protocol is mocked.
 */
export function createFakeIssuer({
  issuer = FAKE_ISSUER,
  discoveredIssuer = issuer,
  endSession = true,
}: FakeIssuerOptions = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'key-1', alg: 'RS256', use: 'sig' };
  const endpoint = (path: string) => new URL(path, issuer).href;
  const metadata = {
    issuer: discoveredIssuer,
    authorization_endpoint: endpoint('authorize'),
    token_endpoint: endpoint('oauth/token'),
    jwks_uri: endpoint('.well-known/jwks.json'),
    ...(endSession && { end_session_endpoint: endpoint('oidc/logout') }),
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    code_challenge_methods_supported: ['S256'],
  };
  const codes = new Map<string, PendingCode>();
  const requests: string[] = [];

  const signIdToken = (claims: Record<string, unknown>) => {
    const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
    const input = `${encode({ alg: 'RS256', kid: jwk.kid, typ: 'JWT' })}.${encode(claims)}`;
    return `${input}.${sign('sha256', Buffer.from(input), privateKey).toString('base64url')}`;
  };

  const tokenResponse = (form: URLSearchParams) => {
    const invalidGrant = Response.json({ error: 'invalid_grant' }, { status: 400 });
    // One code, one exchange.
    const code = codes.get(form.get('code') ?? '');
    codes.delete(form.get('code') ?? '');
    if (!code) {
      return invalidGrant;
    }
    const verifier = form.get('code_verifier') ?? '';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    if (
      challenge !== code.codeChallenge ||
      form.get('redirect_uri') !== code.redirectUri ||
      form.get('client_id') !== FAKE_CLIENT_ID ||
      form.get('client_secret') !== FAKE_CLIENT_SECRET
    ) {
      return invalidGrant;
    }
    const now = Math.floor(Date.now() / 1000);
    const withOverrides: ClaimOverrides = {
      iss: issuer,
      aud: FAKE_CLIENT_ID,
      sub: 'auth0|ada',
      iat: now,
      exp: now + 300,
      nonce: code.nonce,
      email: 'ada@example.com',
      email_verified: true,
      ...code.claims,
    };
    const claims = Object.fromEntries(
      Object.entries(withOverrides).filter(([, value]) => value !== undefined),
    );
    return Response.json({
      access_token: randomUUID(),
      token_type: 'Bearer',
      expires_in: 300,
      id_token: signIdToken(claims),
    });
  };

  const fetch: CustomFetch = (url, { body }) => {
    requests.push(url);
    const { pathname } = new URL(url);
    if (pathname.endsWith('/.well-known/openid-configuration')) {
      return Promise.resolve(Response.json(metadata));
    }
    if (url === metadata.jwks_uri) {
      return Promise.resolve(Response.json({ keys: [jwk] }));
    }
    // openid-client posts the token request as a form.
    if (url === metadata.token_endpoint && body instanceof URLSearchParams) {
      return Promise.resolve(tokenResponse(body));
    }
    return Promise.resolve(new Response('Not found', { status: 404 }));
  };

  return {
    issuer,
    metadata,
    fetch,
    /** Every URL fetched, in order. */
    requests,
    /**
     * The user signs in on the IdP's page opened at `authorizationUrl`: returns the query of
     * the IdP's redirect back to us. `claims` go into the id_token; `iss` adds the RFC 9207
     * parameter.
     */
    signIn(
      authorizationUrl: URL,
      { claims = {}, iss }: { claims?: ClaimOverrides; iss?: string } = {},
    ) {
      const params = authorizationUrl.searchParams;
      const code = randomUUID();
      codes.set(code, {
        nonce: params.get('nonce') ?? '',
        redirectUri: params.get('redirect_uri') ?? '',
        codeChallenge: params.get('code_challenge') ?? '',
        claims,
      });
      return new URLSearchParams({
        code,
        state: params.get('state') ?? '',
        ...(iss !== undefined && { iss }),
      });
    },
  };
}
