import type { Quota } from '@voxscribe/shared';

import { t } from '../../i18n/t';

/** Minutes the way the server rounds them: at most one decimal, "8" rather than "8.0". */
export function formatMinutes(minutes: number): string {
  return new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(minutes);
}

/** When the quota resets (00:00 UTC), in the user's own time zone — "03:00", not "midnight UTC". */
export function formatResetTime(resetsAt: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    ...(timeZone !== undefined && { timeZone }),
  }).format(new Date(resetsAt));
}

/**
 * The header's "Today: 8 of 30 min left", or `undefined` for a user without a personal limit
 * (admins — the server-wide cap still applies to them, but it isn't theirs to watch).
 */
export function describeQuota(quota: Quota): string | undefined {
  if (quota.dailyLimitMin === null || quota.remainingTodayMin === null) {
    return undefined;
  }
  return t('quota.today', {
    remaining: formatMinutes(quota.remainingTodayMin),
    limit: formatMinutes(quota.dailyLimitMin),
  });
}
