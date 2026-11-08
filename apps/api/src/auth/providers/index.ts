import type { OidcClientConfig } from '../../config/env';
import { createOidcProvider, type OidcProviderOptions } from './oidc';
import type { AuthProvider } from './types';

export type { AuthProvider, ExternalProviderId, Identity } from './types';

/**
 * The providers this server has credentials for: the OIDC IdP when `OIDC_*` is set. Callbacks go
 * to our own origin (`/api/auth/callback/oidc`) — through the Vite proxy in dev, exactly as in
 * production.
 */
export function createAuthProviders(
  oidc: OidcClientConfig | undefined,
  appOrigin: string,
  { fetch }: Pick<OidcProviderOptions, 'fetch'> = {},
): AuthProvider[] {
  if (!oidc) {
    return [];
  }
  return [
    createOidcProvider({
      label: oidc.label,
      issuer: new URL(oidc.issuer),
      clientId: oidc.clientId,
      clientSecret: oidc.clientSecret,
      redirectUri: `${appOrigin}/api/auth/callback/oidc`,
      ...(fetch && { fetch }),
    }),
  ];
}
