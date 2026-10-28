import { createOidcProvider, stringClaim } from './oidc';
import type { AuthProvider } from './types';

export interface MicrosoftProviderOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** `common`, `organizations`, `consumers`, or one tenant's id or domain (`MICROSOFT_TENANT`). */
  tenant: string;
}

/**
 * Microsoft identity platform (Entra ID and personal accounts), OIDC v2.0.
 *
 * Multi-tenant issuer: the `common` / `organizations` metadata says
 * `https://login.microsoftonline.com/{tenantid}/v2.0`; openid-client recognises the host and
 * checks each id_token against that template with the token's own `tid`.
 *
 * Email: Microsoft documents the `email` claim as "not guaranteed to be correct" — a tenant admin
 * can put any address on an account (the "nOAuth" attack: sign in to an app as someone else's
 * email). The only verification signal is the optional `xms_edov` claim ("email domain owner
 * verified"), which must be turned on in the app registration (Token configuration → optional
 * claims `email` and `xms_edov`; see docs/auth-setup.md). Without `xms_edov: true` the sign-in
 * is refused.
 */
export function createMicrosoftProvider({
  tenant,
  ...options
}: MicrosoftProviderOptions): AuthProvider {
  return createOidcProvider({
    id: 'microsoft',
    label: 'Microsoft',
    issuer: new URL(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/v2.0`),
    ...options,
    toIdentity(claims) {
      const email = stringClaim(claims, 'email') ?? '';
      return {
        provider: 'microsoft',
        // `sub` is pairwise: stable for this user in this app, meaningless to any other app.
        subject: claims.sub,
        email,
        emailVerified: claims['xms_edov'] === true,
        name: stringClaim(claims, 'name') ?? stringClaim(claims, 'preferred_username') ?? email,
        // No picture in the id_token (only via Microsoft Graph, which we don't call).
      };
    },
  });
}
