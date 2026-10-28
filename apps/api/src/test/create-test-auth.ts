import type { User } from '@voxscribe/shared';
import { sealData } from 'iron-session';

import type { AuthOptions } from '../app';
import { createSessions, type SessionsOptions } from '../auth/session';
import { createLoginTransactions } from '../auth/transaction';
import { createQuotaTracker, type QuotaOptions, type QuotaTracker } from '../budget/quota';

export const TEST_APP_ORIGIN = 'http://localhost:5173';

export const TEST_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';

/** On the default test allowlist. */
export const ADA: User = {
  id: 'google:ada',
  provider: 'google',
  email: 'ada@example.com',
  name: 'Ada',
  role: 'user',
  allowed: true,
};

/** Signed in, but not on the default test allowlist. */
export const EVE: User = {
  id: 'google:eve',
  provider: 'google',
  email: 'eve@example.com',
  name: 'Eve',
  role: 'user',
  allowed: false,
};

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

/** Plenty of minutes, so only the tests about the quota ever reach it. */
export function createTestQuota(options: Partial<QuotaOptions> = {}): QuotaTracker {
  return createQuotaTracker({ dailyMinutesPerUser: 1000, globalDailyMinutes: 10_000, ...options });
}

/**
 * A `Cookie` header with a valid session for this user, sealed the way `Sessions.start` does —
 * without a sign-in round trip in every test.
 */
export async function sessionCookie(user: User): Promise<string> {
  const seal = await sealData(
    { user, issuedAt: Date.now() },
    { password: TEST_SESSION_SECRET, ttl: 3600 },
  );
  return `vx_session=${seal}`;
}
