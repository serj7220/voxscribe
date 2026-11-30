import type { Quota, User } from '@voxscribe/shared';

import { HttpError } from '../lib/http-error';

export interface QuotaOptions {
  /** `DAILY_MINUTES_PER_USER`; admins have no personal limit. */
  dailyMinutesPerUser: number;
  /** `GLOBAL_DAILY_MINUTES`: all users together, admins included — the budget's hard ceiling. */
  globalDailyMinutes: number;
  /** Tests move the clock across midnight. */
  now?: () => number;
  /** Today's usage before this process started, rebuilt from the audit log. */
  seed?: QuotaSeed;
}

/** Usage of one UTC day, as restored on start (`restoreQuotaUsage`). */
export interface QuotaSeed {
  /** `YYYY-MM-DD` in UTC; a seed for any other day is ignored. */
  day: string;
  /** Seconds per email, admins included — they count against the global cap. */
  perUserSec: ReadonlyMap<string, number>;
}

/**
 * Keyed by the verified email, not the user id: at the IdP, Google and email/password with the
 * same email are two accounts (two `sub`s) — one person, one daily budget.
 */
export type QuotaUser = Pick<User, 'email' | 'role'>;

/** Minutes held for one job; given back only if the job ends before any paid call. */
export interface Reservation {
  release(): void;
}

/** What a job may spend, bound to its owner. */
export interface JobBudget {
  /** Holds the recording's minutes or throws `QUOTA_EXCEEDED` — before any upstream call. */
  reserve(durationSec: number): Reservation;
}

export interface QuotaTracker {
  /**
   * The cheap check before an upload: 429 when the user (or everyone) has nothing left today.
   * The recording's length isn't known yet — `JobBudget.reserve` is the check that counts.
   */
  assertAvailable(user: QuotaUser): void;
  forUser(user: QuotaUser): JobBudget;
  /** For `GET /api/me`. */
  quotaOf(user: QuotaUser): Quota;
  /** For the admin page: today's global cap, running jobs' reservations included. */
  globalUsage(): { limitMin: number; usedMin: number };
}

interface DayUsage {
  /** `YYYY-MM-DD` in UTC. */
  day: string;
  perUserSec: Map<string, number>;
  totalSec: number;
}

export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const nextUtcMidnight = (ms: number) => {
  const date = new Date(ms);
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1),
  ).toISOString();
};

const minutesText = (minutes: number) => `${String(minutes)} minute${minutes === 1 ? '' : 's'}`;

/** One decimal: what the user sees ("7.5 min"). Remaining rounds down, never promising more. */
const roundMin = (sec: number) => Math.round(sec / 6) / 10;
const floorMin = (sec: number) => Math.floor(sec / 6) / 10;

/**
 * Daily budget in minutes of audio — what transcription is billed by. In memory, keyed by the
 * user's email (see `QuotaUser`) and UTC day; after a restart today's usage comes back from the
 * audit log as `seed`.
 *
 * Reserved minutes count as used at once, so two jobs started together can't both squeeze
 * through the last few minutes.
 */
export function createQuotaTracker({
  dailyMinutesPerUser,
  globalDailyMinutes,
  now = Date.now,
  seed,
}: QuotaOptions): QuotaTracker {
  const userLimitSec = dailyMinutesPerUser * 60;
  const globalLimitSec = globalDailyMinutes * 60;
  let usage: DayUsage = { day: utcDay(now()), perUserSec: new Map(), totalSec: 0 };
  // Restored just before the start; if midnight passed in between, that usage is yesterday's.
  if (seed?.day === usage.day) {
    for (const [email, sec] of seed.perUserSec) {
      usage.perUserSec.set(email, sec);
      usage.totalSec += sec;
    }
  }

  /** Today's usage; a new UTC day starts from zero. */
  const today = (): DayUsage => {
    const day = utcDay(now());
    if (usage.day !== day) {
      usage = { day, perUserSec: new Map(), totalSec: 0 };
    }
    return usage;
  };

  const remainingSec = (user: QuotaUser) => {
    const { perUserSec, totalSec } = today();
    const global = Math.max(0, globalLimitSec - totalSec);
    if (user.role === 'admin') {
      return { personal: Infinity, global };
    }
    return { personal: Math.max(0, userLimitSec - (perUserSec.get(user.email) ?? 0)), global };
  };

  const exceeded = (message: string) =>
    new HttpError(429, 'QUOTA_EXCEEDED', `${message} The limit resets at 00:00 UTC.`);

  return {
    assertAvailable(user) {
      const { personal, global } = remainingSec(user);
      if (personal <= 0) {
        throw exceeded(`You have used today's ${minutesText(dailyMinutesPerUser)}.`);
      }
      if (global <= 0) {
        throw exceeded('VoxScribe has reached its daily limit for everyone.');
      }
    },

    forUser(user) {
      return {
        reserve(durationSec) {
          const { personal, global } = remainingSec(user);
          if (durationSec > personal) {
            throw exceeded(
              `This recording is ${String(roundMin(durationSec))} min, and you have ${String(floorMin(personal))} min left today.`,
            );
          }
          if (durationSec > global) {
            throw exceeded('VoxScribe has reached its daily limit for everyone.');
          }

          const day = today();
          day.perUserSec.set(user.email, (day.perUserSec.get(user.email) ?? 0) + durationSec);
          day.totalSec += durationSec;

          let released = false;
          return {
            release() {
              // Once, and only into the day it was taken from: after midnight it's gone anyway.
              if (released || usage !== day) {
                return;
              }
              released = true;
              day.perUserSec.set(user.email, (day.perUserSec.get(user.email) ?? 0) - durationSec);
              day.totalSec -= durationSec;
            },
          };
        },
      };
    },

    quotaOf(user) {
      const { personal, global } = remainingSec(user);
      const isAdmin = user.role === 'admin';
      return {
        dailyLimitMin: isAdmin ? null : dailyMinutesPerUser,
        usedTodayMin: roundMin(today().perUserSec.get(user.email) ?? 0),
        remainingTodayMin: floorMin(Math.min(personal, global)),
        resetsAt: nextUtcMidnight(now()),
      };
    },

    globalUsage() {
      return { limitMin: globalDailyMinutes, usedMin: roundMin(today().totalSec) };
    },
  };
}
