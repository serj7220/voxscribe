import * as client from 'openid-client';

import type { AuthorizationChecks, AuthProvider, ExternalProviderId, Identity } from './types';

/** The parts of an id_token's claims the adapters read; everything else is ignored. */
export type IdTokenClaims = Record<string, unknown> & { sub: string };

export interface OidcProviderOptions {
  id: ExternalProviderId;
  label: string;
  /** Discovery URL base: `<issuer>/.well-known/openid-configuration`. */
  issuer: URL;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Provider-specific claim mapping — and the email verification rule. */
  toIdentity: (claims: IdTokenClaims) => Identity;
}

/**
 * OpenID Connect via `openid-client`: discovery, PKCE + state + nonce, code exchange, id_token
 * validation (signature from the provider's JWKS, issuer, audience, expiry, nonce).
 *
 * Discovery runs on the first sign-in, not at startup: the server starts even if a provider is
 * down, and tests never reach the network. A failed discovery is retried on the next sign-in.
 */
export function createOidcProvider({
  id,
  label,
  issuer,
  clientId,
  clientSecret,
  redirectUri,
  toIdentity,
}: OidcProviderOptions): AuthProvider {
  let configuration: Promise<client.Configuration> | undefined;
  const getConfiguration = () => {
    configuration ??= client.discovery(issuer, clientId, clientSecret).catch((error: unknown) => {
      configuration = undefined;
      throw error;
    });
    return configuration;
  };

  return {
    id,
    label,

    async createAuthorizationUrl({ state, nonce, codeChallenge }) {
      return client.buildAuthorizationUrl(await getConfiguration(), {
        redirect_uri: redirectUri,
        scope: 'openid email profile',
        state,
        nonce,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
    },

    async handleCallback(currentUrl: URL, { state, nonce, codeVerifier }: AuthorizationChecks) {
      const tokens = await client.authorizationCodeGrant(await getConfiguration(), currentUrl, {
        expectedState: state,
        expectedNonce: nonce,
        pkceCodeVerifier: codeVerifier,
      });
      const claims = tokens.claims();
      // `expectedNonce` makes the id_token required, so this is only a type guard.
      if (!claims) {
        throw new Error('No id_token in the token response');
      }
      // The tokens go out of scope here: we never call the provider again.
      return toIdentity(claims);
    },
  };
}

export function stringClaim(claims: IdTokenClaims, name: string): string | undefined {
  const value = claims[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

export function httpsUrlClaim(claims: IdTokenClaims, name: string): string | undefined {
  const value = stringClaim(claims, name);
  return value?.startsWith('https://') ? value : undefined;
}
