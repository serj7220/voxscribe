import type { AuthProviderId } from '@voxscribe/shared';

/** The real providers; `dev` signs in without one (`POST /api/auth/dev-login`). */
export type ExternalProviderId = Exclude<AuthProviderId, 'dev'>;

/** Who the provider says signed in. */
export interface Identity {
  provider: ExternalProviderId;
  /** The provider's stable id for the account — never the email. */
  subject: string;
  email: string;
  /** Whether the provider vouches for the email; the callback refuses `false`. */
  emailVerified: boolean;
  name: string;
  avatarUrl?: string;
}

/** What a provider needs from the sign-in started in this browser (see `LoginTransaction`). */
export interface AuthorizationChecks {
  state: string;
  nonce: string;
  codeVerifier: string;
}

export interface AuthProvider {
  readonly id: ExternalProviderId;
  /** Button text on the login page. */
  readonly label: string;
  /** Where to send the browser: the provider's sign-in page with our PKCE challenge, state, nonce. */
  createAuthorizationUrl(
    checks: Omit<AuthorizationChecks, 'codeVerifier'> & { codeChallenge: string },
  ): Promise<URL>;
  /**
   * Validates the provider's redirect back (`currentUrl` is our callback URL with its query),
   * exchanges the code and returns the identity. Throws on any mismatch or provider error.
   */
  handleCallback(currentUrl: URL, checks: AuthorizationChecks): Promise<Identity>;
}
