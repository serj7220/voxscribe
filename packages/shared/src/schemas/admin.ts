import { z } from 'zod';

import { AuditStatusSchema, JobAuditRecordSchema, LowercaseEmailSchema } from './audit';
import { UserIdSchema } from './auth';

/** A UTC month, `YYYY-MM` — also the month in the audit log's file name. */
export const MonthKeySchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month as YYYY-MM.');

export type MonthKey = z.infer<typeof MonthKeySchema>;

const count = z.number().int().nonnegative();
const minutes = z.number().nonnegative();

/** Usage over a period, from the audit log; a record counts for the UTC day/month of its `ts`. */
const usageTotals = {
  /** Finished jobs, whatever their status. */
  jobs: count,
  /** Minutes charged to quotas (refunded jobs count 0). */
  minutes,
  /** Estimated cost of jobs and summary calls — the providers' Usage pages are the truth. */
  costUsd: z.number().nonnegative(),
  /** Records left out of `costUsd`: their model has no price in the table. */
  unpricedRecords: count,
};

/** Response of `GET /api/admin/summary`. */
export const AdminSummarySchema = z.object({
  today: z.object({ day: z.iso.date(), ...usageTotals }),
  month: z.object({ month: MonthKeySchema, ...usageTotals }),
  /** The oldest date of the server's price table: the costs are estimated with prices of that day. */
  pricesAsOf: z.iso.date(),
  /** The server-wide daily cap (`GLOBAL_DAILY_MINUTES`) and how much of it is used today. */
  globalCap: z.object({ limitMin: minutes, usedMin: minutes }),
  /** Problems with the audit log. */
  audit: z.object({
    /** Records that couldn't be written since the server started — the jobs finished normally. */
    writeFailures: count,
    /** Lines in this month's file that aren't a valid record (skipped by every reader). */
    malformedLines: count,
  }),
});

export type AdminSummary = z.infer<typeof AdminSummarySchema>;

/**
 * One user's usage in a month (by the records' `ts`). Users are grouped by email, as the quota
 * is; anyone with a job or a summary call in the month is listed.
 */
export const AdminUserUsageSchema = z.object({
  email: LowercaseEmailSchema,
  /** Every account with this email active in the month (e.g. Google and a password). */
  userIds: z.array(UserIdSchema).min(1),
  jobsToday: count,
  minToday: minutes,
  jobsMonth: count,
  minMonth: minutes,
  costMonthUsd: z.number().nonnegative(),
  /** `null` — only summary calls this month (on a job of an earlier month). */
  lastJobAt: z.iso.datetime().nullable(),
});

export type AdminUserUsage = z.infer<typeof AdminUserUsageSchema>;

/** Response of `GET /api/admin/users?month=YYYY-MM`, sorted by `minMonth`, most first. */
export const AdminUsersResponseSchema = z.object({
  month: MonthKeySchema,
  users: z.array(AdminUserUsageSchema),
});

export type AdminUsersResponse = z.infer<typeof AdminUsersResponseSchema>;

/** Response of `GET /api/admin/jobs`, newest first. */
export const AdminJobsPageSchema = z.object({
  jobs: z.array(JobAuditRecordSchema),
  /** Pass it as `cursor` for the next page; `null` — this is the last one. */
  nextCursor: z.string().min(1).nullable(),
});

export type AdminJobsPage = z.infer<typeof AdminJobsPageSchema>;

/** Query of `GET /api/admin/users`; without `month` — the current one. */
export const AdminUsersQuerySchema = z.object({ month: MonthKeySchema.optional() });

export type AdminUsersQuery = z.infer<typeof AdminUsersQuerySchema>;

export const ADMIN_JOBS_PAGE_SIZE = 50;
export const ADMIN_JOBS_MAX_PAGE_SIZE = 100;

/**
 * Query of `GET /api/admin/jobs`. `from` / `to` — UTC dates of the records' `ts`, both
 * inclusive; `cursor` — `nextCursor` of the previous page, opaque.
 */
export const AdminJobsQuerySchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    email: z.string().trim().toLowerCase().pipe(LowercaseEmailSchema).optional(),
    status: AuditStatusSchema.optional(),
    cursor: z.string().min(1).max(200).optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(ADMIN_JOBS_MAX_PAGE_SIZE)
      .default(ADMIN_JOBS_PAGE_SIZE),
  })
  .refine(({ from, to }) => from === undefined || to === undefined || from <= to, {
    path: ['to'],
    message: '`to` is before `from`.',
  });

export type AdminJobsQueryInput = z.input<typeof AdminJobsQuerySchema>;
export type AdminJobsQuery = z.output<typeof AdminJobsQuerySchema>;

export const ACCESS_SOURCES = ['env', 'admin'] as const;

export const AccessSourceSchema = z.enum(ACCESS_SOURCES);

export type AccessSource = z.infer<typeof AccessSourceSchema>;

/**
 * One allowed email. `env` — from `ALLOWED_EMAILS`, read-only on the admin page (it changes only
 * with the server's config); `admin` — added on the admin page, can be removed there.
 */
export const AccessEntrySchema = z.discriminatedUnion('source', [
  z.object({ email: LowercaseEmailSchema, source: z.literal('env') }),
  z.object({
    email: LowercaseEmailSchema,
    source: z.literal('admin'),
    addedAt: z.iso.datetime(),
    /** The admin's email. */
    addedBy: LowercaseEmailSchema,
  }),
]);

export type AccessEntry = z.infer<typeof AccessEntrySchema>;

/** Response of `GET /api/admin/access`: who may use the app. */
export const AccessListSchema = z.object({
  entries: z.array(AccessEntrySchema),
  /** `ALLOWED_EMAIL_DOMAINS`: every verified email at these domains is allowed. Read-only. */
  domains: z.array(z.string().min(1)),
  /** `ADMIN_EMAILS` — admins come only from the config, never from the admin page. */
  admins: z.array(LowercaseEmailSchema),
});

export type AccessList = z.infer<typeof AccessListSchema>;

/** An email typed by an admin: trimmed and lowercased before it is checked. */
export const AccessEmailInputSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.'));

/** Body of `POST /api/admin/access`; the admin page's form validates with it too. */
export const AccessAddRequestSchema = z.object({ email: AccessEmailInputSchema });

export type AccessAddRequestInput = z.input<typeof AccessAddRequestSchema>;
export type AccessAddRequest = z.output<typeof AccessAddRequestSchema>;
