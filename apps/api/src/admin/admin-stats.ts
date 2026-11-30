import {
  type AdminJobsPage,
  type AdminJobsQuery,
  type AdminSummary,
  type AdminUsersResponse,
  type AdminUserUsage,
  type AuditRecord,
  type JobAuditRecord,
  MonthKeySchema,
  type UserId,
} from '@voxscribe/shared';

import type { AuditLog } from '../audit/audit-log';
import type { AuditReader } from '../audit/audit-reader';
import { monthOf } from '../audit/audit-sink';
import { type QuotaTracker, utcDay } from '../budget/quota';
import { HttpError } from '../lib/http-error';
import { PRICES_AS_OF } from '../pricing/pricing';

/** The admin page's numbers, all from the audit log (plus the quota's live global usage). */
export interface AdminStats {
  summary(): Promise<AdminSummary>;
  /** Without `month` — the current one. */
  users(month?: string): Promise<AdminUsersResponse>;
  jobs(query: AdminJobsQuery): Promise<AdminJobsPage>;
}

export interface AdminStatsOptions {
  reader: AuditReader;
  audit: AuditLog;
  quota: QuotaTracker;
  now?: () => number;
}

/** Sums of floats: rounded so `0.1 + 0.2` doesn't reach the page as `0.30000000000000004`. */
const roundTo = (value: number, digits: number) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
const roundMin = (value: number) => roundTo(value, 3);
const roundUsd = (value: number) => roundTo(value, 6);

/** The `YYYY-MM-DD` of a record's `ts` — an ISO time in UTC, so its first ten characters. */
const dayOf = (record: AuditRecord) => record.ts.slice(0, 10);

/** Jobs and summary calls; access changes cost nothing. */
function totalsOf(records: readonly AuditRecord[]) {
  let jobs = 0;
  let minutes = 0;
  let costUsd = 0;
  let unpricedRecords = 0;
  for (const record of records) {
    if (record.type === 'access') {
      continue;
    }
    if (record.type === 'job') {
      jobs++;
      minutes += record.billedMin;
    }
    if (record.costUsd === null) {
      unpricedRecords++;
    } else {
      costUsd += record.costUsd;
    }
  }
  return { jobs, minutes: roundMin(minutes), costUsd: roundUsd(costUsd), unpricedRecords };
}

interface Cursor {
  month: string;
  line: number;
}

/**
 * `nextCursor`: the month and line of the last job on the page. The next page continues with
 * the lines above it — the file only grows, so jobs finished meanwhile don't shift the pages.
 */
const encodeCursor = ({ month, line }: Cursor) =>
  Buffer.from(`${month}:${String(line)}`).toString('base64url');

function decodeCursor(cursor: string): Cursor {
  const match = /^(\d{4}-\d{2}):([1-9]\d{0,8})$/.exec(
    Buffer.from(cursor, 'base64url').toString('utf8'),
  );
  if (!match?.[1] || !match[2] || !MonthKeySchema.safeParse(match[1]).success) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Some request fields are invalid.', {
      details: [{ field: 'cursor', message: 'Not a cursor from this server.' }],
    });
  }
  return { month: match[1], line: Number(match[2]) };
}

/**
 * Every period is the UTC day or month of the records' `ts` — when a job ended or a summary call
 * was made. `globalCap.usedMin` is the quota's own live number instead: it counts running jobs'
 * reservations and charges a job to the day it was reserved, so near midnight or while jobs run
 * it may differ a little from `today.minutes`.
 */
export function createAdminStats({
  reader,
  audit,
  quota,
  now = Date.now,
}: AdminStatsOptions): AdminStats {
  const records = async (month: string) => {
    const { entries, malformedLines } = await reader.readMonth(month);
    return { records: entries.map(({ record }) => record), malformedLines };
  };

  return {
    async summary() {
      const day = utcDay(now());
      const month = monthOf(day);
      const { records: monthRecords, malformedLines } = await records(month);
      return {
        today: { day, ...totalsOf(monthRecords.filter((record) => dayOf(record) === day)) },
        month: { month, ...totalsOf(monthRecords) },
        pricesAsOf: PRICES_AS_OF,
        globalCap: quota.globalUsage(),
        audit: { writeFailures: audit.stats().writeFailures, malformedLines },
      };
    },

    async users(month) {
      const today = utcDay(now());
      const selected = month ?? monthOf(today);
      const byEmail = new Map<string, AdminUserUsage & { ids: Set<UserId> }>();

      for (const record of (await records(selected)).records) {
        if (record.type === 'access') {
          continue;
        }
        let user = byEmail.get(record.email);
        if (!user) {
          user = {
            email: record.email,
            userIds: [],
            ids: new Set(),
            jobsToday: 0,
            minToday: 0,
            jobsMonth: 0,
            minMonth: 0,
            costMonthUsd: 0,
            lastJobAt: null,
          };
          byEmail.set(record.email, user);
        }
        user.ids.add(record.userId);
        user.costMonthUsd += record.costUsd ?? 0;
        if (record.type === 'job') {
          user.jobsMonth++;
          user.minMonth += record.billedMin;
          if (user.lastJobAt === null || record.ts > user.lastJobAt) {
            user.lastJobAt = record.ts;
          }
          if (dayOf(record) === today) {
            user.jobsToday++;
            user.minToday += record.billedMin;
          }
        }
      }

      const users = [...byEmail.values()]
        .map(({ ids, ...user }) => ({
          ...user,
          userIds: [...ids],
          minToday: roundMin(user.minToday),
          minMonth: roundMin(user.minMonth),
          costMonthUsd: roundUsd(user.costMonthUsd),
        }))
        .sort((a, b) => b.minMonth - a.minMonth || a.email.localeCompare(b.email));
      return { month: selected, users };
    },

    async jobs({ from, to, email, status, cursor, limit }) {
      const after = cursor === undefined ? undefined : decodeCursor(cursor);
      const months = (await reader.months()).filter(
        (month) =>
          (from === undefined || month >= monthOf(from)) &&
          (to === undefined || month <= monthOf(to)) &&
          (after === undefined || month <= after.month),
      );

      // One more than the page: whether there is a next page, without reading further.
      const found: { month: string; line: number; record: JobAuditRecord }[] = [];
      for (const month of months) {
        const { entries } = await reader.readMonth(month);
        for (let index = entries.length - 1; index >= 0 && found.length <= limit; index--) {
          const entry = entries[index];
          if (entry?.record.type !== 'job') {
            continue;
          }
          const { line, record } = entry;
          const day = dayOf(record);
          if (
            (after?.month === month && line >= after.line) ||
            (from !== undefined && day < from) ||
            (to !== undefined && day > to) ||
            (email !== undefined && record.email !== email) ||
            (status !== undefined && record.status !== status)
          ) {
            continue;
          }
          found.push({ month, line, record });
        }
        if (found.length > limit) {
          break;
        }
      }

      const page = found.slice(0, limit);
      const last = page.at(-1);
      return {
        jobs: page.map(({ record }) => record),
        nextCursor: found.length > limit && last ? encodeCursor(last) : null,
      };
    },
  };
}
