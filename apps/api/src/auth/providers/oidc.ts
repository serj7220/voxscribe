import * as client from 'openid-client';

import type { AuthorizationChecks, AuthProvider, Identity } from './types';

/** The parts of an id_token's claims we read; everything else is ignored. */
type IdTokenClaims = Record<string, unknown> & { sub: string };

export interface OidcProviderOptions {
  /** Button text on the login page (`OIDC_PROVIDER_LABEL`). */
  label: string;
  /**
   * The issuer identifier (`OIDC_ISSUER`), never built by hand: discovery fetches
   * `<issuer>/.well-known/openid-configuration` and refuses a document whose `issuer` differs.
   */
  issuer: URL;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Replaces `fetch` for every request to the IdP — tests run a fake IdP without the network. */
  fetch?: client.CustomFetch;
}

/** The id_token lacks a claim we can't sign anyone in without; `code` goes to the log. */
export class MissingClaimError extends Error {
  override readonly name = 'MissingClaimError';
  readonly code: string;

  constructor(claim: string) {
    super(`The id_token has no \`${claim}\` claim`);
    this.code = `MISSING_${claim.toUpperCase()}`;
  }
}

/**
 * One generic OpenID Connect provider (ADR-0009): any IdP with discovery — Auth0 now, a
 * self-hosted one later — by changing env only.
 *
 * `openid-client` (certified) does the protocol: discovery, PKCE + state + nonce, the code
 * exchange, id_token validation (signature from the IdP's JWKS, issuer, audience, expiry, nonce)
 * and the RFC 9207 `iss` check on the callback. We map the verified claims.
 *
 * Discovery runs on the first sign-in, not at startup: the server starts even if the IdP is
 * down, and tests never reach the network. A failed discovery is retried on the next sign-in.
 */
export function createOidcProvider({
  label,
  issuer,
  clientId,
  clientSecret,
  redirectUri,
  fetch,
}: OidcProviderOptions): AuthProvider {
  let configuration: Promise<client.Configuration> | undefined;
  const getConfiguration = () => {
    configuration ??= client
      .discovery(
        issuer,
        clientId,
        clientSecret,
        undefined,
        fetch && { [client.customFetch]: fetch },
      )
      .catch((error: unknown) => {
        configuration = undefined;
        throw error;
      });
    return configuration;
  };

  return {
    id: 'oidc',
    label,

    async createAuthorizationUrl({ state, nonce, codeChallenge }, extraParams = {}) {
      return client.buildAuthorizationUrl(await getConfiguration(), {
        ...extraParams,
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
      // The tokens go out of scope here: we never call the IdP's APIs, and logout needs only
      // the `sid` claim, not the id_token.
      return toIdentity(claims);
    },

    async createLogoutUrl({ sessionId, postLogoutRedirectUri }) {
      const config = await getConfiguration();
      if (config.serverMetadata().end_session_endpoint === undefined) {
        return undefined;
      }
      // `client_id` (added by openid-client) makes the IdP check the redirect against this
      // application's allowed logout URLs. `logout_hint` = the IdP session to end: with it Auth0
      // skips its "log out?" prompt, without the id_token we chose not to keep (`id_token_hint`).
      return client.buildEndSessionUrl(config, {
        post_logout_redirect_uri: postLogoutRedirectUri,
        ...(sessionId !== undefined && { logout_hint: sessionId }),
      });
    },
  };
}

/** Standard OIDC claims only, so the mapping holds for any IdP. */
function toIdentity(claims: IdTokenClaims): Identity {
  const email = stringClaim(claims, 'email');
  if (!email) {
    throw new MissingClaimError('email');
  }
  const avatarUrl = httpsUrlClaim(claims, 'picture');
  const sessionId = stringClaim(claims, 'sid');
  return {
    provider: 'oidc',
    subject: claims.sub,
    email,
    // Only a boolean `true` counts: a missing claim or the string "true" is unverified.
    emailVerified: claims['email_verified'] === true,
    name: stringClaim(claims, 'name') ?? email,
    ...(avatarUrl && { avatarUrl }),
    ...(sessionId && { sessionId }),
  };
}

function stringClaim(claims: IdTokenClaims, name: string): string | undefined {
  const value = claims[name];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** HTTPS only: the URL ends up in an `<img src>`. */
function httpsUrlClaim(claims: IdTokenClaims, name: string): string | undefined {
  const value = stringClaim(claims, name);
  return value?.startsWith('https://') ? value : undefined;
}
