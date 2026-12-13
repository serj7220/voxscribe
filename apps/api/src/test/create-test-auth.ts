import type { User } from '@voxscribe/shared';
import { sealData } from 'iron-session';
import { pino } from 'pino';

import { type AccessManager, createAccessManager } from '../access/access-manager';
import { type AccessStore, createMemoryAccessStore } from '../access/access-store';
import { type AccessRequestStore, createMemoryAccessRequestStore } from '../access/request-store';
import type { AuthOptions } from '../app';
import { type AuditLog, createAuditLog } from '../audit/audit-log';
import { createMemoryAuditSink } from '../audit/audit-sink';
import type { AccessLists } from '../auth/access';
import { createSessions, type SessionsOptions } from '../auth/session';
import { createLoginTransactions } from '../auth/transaction';
import { createQuotaTracker, type QuotaOptions, type QuotaTracker } from '../budget/quota';

export const TEST_APP_ORIGIN = 'http://localhost:5173';

export const TEST_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';

/** On the default test allowlist. */
export const ADA: User = {
  id: 'oidc:ada',
  provider: 'oidc',
  email: 'ada@example.com',
  name: 'Ada',
  role: 'user',
  allowed: true,
};

/** Signed in, but not on the default test allowlist. */
export const EVE: User = {
  id: 'oidc:eve',
  provider: 'oidc',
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
    access: createTestAccess(),
    ...options,
  };
}

/** The default test allowlist: only Ada. */
export const TEST_ACCESS_LISTS: AccessLists = {
  allowedEmails: ['ada@example.com'],
  allowedEmailDomains: [],
  adminEmails: [],
};

/** The config's lists plus an admin page kept in memory; nothing on disk. */
export function createTestAccess(
  lists: AccessLists = TEST_ACCESS_LISTS,
  {
    store = createMemoryAccessStore(),
    requests = createMemoryAccessRequestStore(),
    audit = createAuditLog({ sink: createMemoryAuditSink(), logger: pino({ level: 'silent' }) }),
  }: { store?: AccessStore; requests?: AccessRequestStore; audit?: AuditLog } = {},
): AccessManager {
  return createAccessManager({ lists, store, requests, audit });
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
