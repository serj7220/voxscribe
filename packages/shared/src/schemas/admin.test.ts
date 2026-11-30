import { describe, expect, it } from 'vitest';

import {
  AccessAddRequestSchema,
  AccessListSchema,
  AdminJobsPageSchema,
  AdminJobsQuerySchema,
  AdminSummarySchema,
  AdminUsersQuerySchema,
  AdminUsersResponseSchema,
  MonthKeySchema,
} from './admin';

const totals = { jobs: 3, minutes: 12.5, costUsd: 0.21, unpricedRecords: 0 };

describe('MonthKeySchema', () => {
  it.each(['2026-01', '2026-11', '2026-12'])('accepts %s', (month) => {
    expect(MonthKeySchema.parse(month)).toBe(month);
  });

  it.each(['2026-00', '2026-13', '2026-1', '2026/11', '26-11'])('rejects %s', (month) => {
    expect(MonthKeySchema.safeParse(month).success).toBe(false);
  });
});

describe('AdminSummarySchema', () => {
  it('accepts today, the month, the global cap and the audit counters', () => {
    const summary = {
      today: { day: '2026-11-28', ...totals },
      month: { month: '2026-11', ...totals, jobs: 40, unpricedRecords: 2 },
      pricesAsOf: '2026-11-28',
      globalCap: { limitMin: 180, usedMin: 12.5 },
      audit: { writeFailures: 0, malformedLines: 1 },
    };
    expect(AdminSummarySchema.parse(summary)).toEqual(summary);
  });
});

describe('AdminUsersResponseSchema', () => {
  it('accepts users grouped by email with all their accounts', () => {
    const body = {
      month: '2026-11',
      users: [
        {
          email: 'ada@example.com',
          userIds: ['oidc:google-oauth2|1', 'oidc:auth0|2'],
          jobsToday: 1,
          minToday: 6.4,
          jobsMonth: 9,
          minMonth: 50.2,
          costMonthUsd: 0.4,
          lastJobAt: '2026-11-28T10:15:30.000Z',
        },
      ],
    };
    expect(AdminUsersResponseSchema.parse(body)).toEqual(body);
  });

  it('accepts a user with only summary calls this month (no job: lastJobAt null)', () => {
    const user = {
      email: 'ada@example.com',
      userIds: ['oidc:auth0|2'],
      jobsToday: 0,
      minToday: 0,
      jobsMonth: 0,
      minMonth: 0,
      costMonthUsd: 0.01,
      lastJobAt: null,
    };
    expect(AdminUsersResponseSchema.parse({ month: '2026-12', users: [user] }).users).toEqual([
      user,
    ]);
  });

  it('rejects a user without an account id', () => {
    const user = {
      email: 'ada@example.com',
      userIds: [],
      jobsToday: 0,
      minToday: 0,
      jobsMonth: 1,
      minMonth: 1,
      costMonthUsd: 0,
      lastJobAt: '2026-11-01T00:00:00.000Z',
    };
    expect(AdminUsersResponseSchema.safeParse({ month: '2026-11', users: [user] }).success).toBe(
      false,
    );
  });
});

describe('AdminJobsPageSchema', () => {
  it('accepts an empty last page', () => {
    expect(AdminJobsPageSchema.parse({ jobs: [], nextCursor: null })).toEqual({
      jobs: [],
      nextCursor: null,
    });
  });

  it('accepts only job records', () => {
    const access = {
      v: 1,
      ts: '2026-11-28T11:00:00.000Z',
      type: 'access',
      action: 'allow',
      email: 'eve@example.com',
      byUserId: 'oidc:auth0|1',
    };
    expect(AdminJobsPageSchema.safeParse({ jobs: [access], nextCursor: null }).success).toBe(false);
  });
});

describe('AccessListSchema', () => {
  it('accepts config and admin-page entries, domains and admins', () => {
    const list = {
      entries: [
        { email: 'ada@example.com', source: 'env' },
        {
          email: 'eve@example.com',
          source: 'admin',
          addedAt: '2026-11-28T11:00:00.000Z',
          addedBy: 'ada@example.com',
        },
      ],
      domains: ['example.org'],
      admins: ['ada@example.com'],
    };
    expect(AccessListSchema.parse(list)).toEqual(list);
  });

  it('needs who added an admin-page entry and when', () => {
    const list = {
      entries: [{ email: 'eve@example.com', source: 'admin' }],
      domains: [],
      admins: [],
    };
    expect(AccessListSchema.safeParse(list).success).toBe(false);
  });
});

describe('AccessAddRequestSchema', () => {
  it('trims and lowercases the email', () => {
    expect(AccessAddRequestSchema.parse({ email: '  Eve@Example.COM ' })).toEqual({
      email: 'eve@example.com',
    });
  });

  it('rejects something that is not an email', () => {
    const result = AccessAddRequestSchema.safeParse({ email: 'eve at example' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Enter a valid email address.');
  });
});

describe('AdminUsersQuerySchema', () => {
  it('takes an optional month', () => {
    expect(AdminUsersQuerySchema.parse({})).toEqual({});
    expect(AdminUsersQuerySchema.parse({ month: '2026-11' })).toEqual({ month: '2026-11' });
    expect(AdminUsersQuerySchema.safeParse({ month: '2026-13' }).success).toBe(false);
  });
});

describe('AdminJobsQuerySchema', () => {
  it('defaults the page size and reads numbers from the query string', () => {
    expect(AdminJobsQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(AdminJobsQuerySchema.parse({ limit: '100' })).toEqual({ limit: 100 });
  });

  it('normalises the email and keeps the filters', () => {
    expect(
      AdminJobsQuerySchema.parse({
        from: '2026-11-01',
        to: '2026-11-01',
        email: ' Ada@Example.com ',
        status: 'failed',
        cursor: 'abc',
      }),
    ).toEqual({
      from: '2026-11-01',
      to: '2026-11-01',
      email: 'ada@example.com',
      status: 'failed',
      cursor: 'abc',
      limit: 50,
    });
  });

  it.each([
    ['a page over 100', { limit: '101' }],
    ['an empty page', { limit: '0' }],
    ['a fractional page', { limit: '1.5' }],
    ['a date that is a datetime', { from: '2026-11-01T00:00:00Z' }],
    ['to before from', { from: '2026-11-02', to: '2026-11-01' }],
    ['an unknown status', { status: 'running' }],
    ['an invalid email', { email: 'nope' }],
    ['a repeated filter', { status: ['failed', 'completed'] }],
  ])('rejects %s', (_case, query) => {
    expect(AdminJobsQuerySchema.safeParse(query).success).toBe(false);
  });
});
