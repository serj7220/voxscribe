import type { AuthOptions } from '../app';
import { createSessions, type SessionsOptions } from '../auth/session';
import { createLoginTransactions } from '../auth/transaction';

export const TEST_APP_ORIGIN = 'http://localhost:5173';

export const TEST_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';

/** Dev mode, a fixed origin and secret, plain-HTTP cookies; any part can be replaced. */
export function createTestAuth(
  options: Partial<AuthOptions> = {},
  sessionOptions: Partial<SessionsOptions> = {},
): AuthOptions {
  return {
    appOrigin: TEST_APP_ORIGIN,
    sessions: createSessions({
      secret: TEST_SESSION_SECRET,
      ttlHours: 1,
      secure: false,
      ...sessionOptions,
    }),
    transactions: createLoginTransactions({ secret: TEST_SESSION_SECRET, secure: false }),
    providers: [],
    mode: 'dev',
    access: { allowedEmails: ['ada@example.com'], allowedEmailDomains: [], adminEmails: [] },
    ...options,
  };
}
