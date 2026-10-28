import { createOidcProvider, httpsUrlClaim, stringClaim } from './oidc';
import type { AuthProvider } from './types';

export interface GoogleProviderOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function createGoogleProvider(options: GoogleProviderOptions): AuthProvider {
  return createOidcProvider({
    id: 'google',
    label: 'Google',
    issuer: new URL('https://accounts.google.com'),
    ...options,
    toIdentity(claims) {
      const email = stringClaim(claims, 'email') ?? '';
      const avatarUrl = httpsUrlClaim(claims, 'picture');
      return {
        provider: 'google',
        subject: claims.sub,
        email,
        // Google says so explicitly; only `true` counts.
        emailVerified: claims['email_verified'] === true,
        name: stringClaim(claims, 'name') ?? email,
        ...(avatarUrl && { avatarUrl }),
      };
    },
  });
}
