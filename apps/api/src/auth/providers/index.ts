import type { AuthProvidersConfig } from '../../config/env';
import { createGitHubProvider } from './github';
import { createGoogleProvider } from './google';
import { createMicrosoftProvider } from './microsoft';
import type { AuthProvider } from './types';

export type { AuthProvider, ExternalProviderId, Identity } from './types';

/**
 * The providers this server has credentials for, in button order. Callbacks go to our own
 * origin (`/api/auth/callback/<id>`) — through the Vite proxy in dev, exactly as in production.
 */
export function createAuthProviders(
  config: AuthProvidersConfig,
  appOrigin: string,
): AuthProvider[] {
  const redirectUri = (id: string) => `${appOrigin}/api/auth/callback/${id}`;
  return [
    config.google && createGoogleProvider({ ...config.google, redirectUri: redirectUri('google') }),
    config.github && createGitHubProvider({ ...config.github, redirectUri: redirectUri('github') }),
    config.microsoft &&
      createMicrosoftProvider({ ...config.microsoft, redirectUri: redirectUri('microsoft') }),
  ].filter((provider) => provider !== undefined);
}
