import { QuotaSchema } from '@voxscribe/shared';
import { describe, expect, it } from 'vitest';

import { createQuotaTracker, type QuotaOptions } from './quota';

const ADA = { email: 'ada@example.com', role: 'user' } as const;
const GRACE = { email: 'grace@example.com', role: 'user' } as const;
const ROOT = { email: 'root@example.com', role: 'admin' } as const;

const MIN = 60;

/** A clock the test moves; starts at 2026-10-28 23:00 UTC, an hour before midnight. */
function createClock() {
  let ms = Date.UTC(2026, 9, 28, 23, 0, 0);
  return {
    now: () => ms,
    advance(minutes: number) {
      ms += minutes * 60 * 1000;
    },
  };
}

function createTracker(options: Partial<QuotaOptions> = {}) {
  const clock = createClock();
  const tracker = createQuotaTracker({
    dailyMinutesPerUser: 30,
    globalDailyMinutes: 50,
    now: clock.now,
    ...options,
  });
  return { tracker, clock };
}

const quotaError = { status: 429, code: 'QUOTA_EXCEEDED' };

/** The error `fn` throws — to check its fields one by one. */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the call to throw');
}

describe('QuotaTracker', () => {
  it('reports a fresh day', () => {
    const { tracker } = createTracker();

    const quota = tracker.quotaOf(ADA);

    expect(QuotaSchema.parse(quota)).toEqual({
      dailyLimitMin: 30,
      usedTodayMin: 0,
      remainingTodayMin: 30,
      resetsAt: '2026-10-29T00:00:00.000Z',
    });
  });

  it('counts a reservation as used at once', () => {
    const { tracker } = createTracker();

    tracker.forUser(ADA).reserve(7.5 * MIN);

    expect(tracker.quotaOf(ADA)).toMatchObject({ usedTodayMin: 7.5, remainingTodayMin: 22.5 });
    // Someone else's minutes are their own.
    expect(tracker.quotaOf(GRACE)).toMatchObject({ usedTodayMin: 0, remainingTodayMin: 30 });
  });

  it('shares one budget between two sign-in methods with the same email', () => {
    const { tracker } = createTracker();
    // At the IdP, Google and email/password are two accounts (two `sub`s, two user ids).
    const viaGoogle = { id: 'oidc:google-oauth2|1', ...ADA };
    const viaPassword = { id: 'oidc:auth0|2', ...ADA };

    tracker.forUser(viaGoogle).reserve(20 * MIN);

    expect(tracker.quotaOf(viaPassword)).toMatchObject({ usedTodayMin: 20, remainingTodayMin: 10 });
    expect(thrown(() => tracker.forUser(viaPassword).reserve(11 * MIN))).toMatchObject(quotaError);
  });

  it('gives the minutes back on release, once', () => {
    const { tracker } = createTracker();
    const reservation = tracker.forUser(ADA).reserve(10 * MIN);

    reservation.release();
    reservation.release();

    expect(tracker.quotaOf(ADA)).toMatchObject({ usedTodayMin: 0, remainingTodayMin: 30 });
  });

  it('accepts a recording that uses exactly what is left', () => {
    const { tracker } = createTracker();

    tracker.forUser(ADA).reserve(30 * MIN);

    expect(tracker.quotaOf(ADA).remainingTodayMin).toBe(0);
  });

  it('refuses a recording longer than the minutes left, without counting it', () => {
    const { tracker } = createTracker();
    tracker.forUser(ADA).reserve(25 * MIN);

    const error = thrown(() => tracker.forUser(ADA).reserve(6 * MIN));
    expect(error).toMatchObject(quotaError);
    expect(error).toHaveProperty(
      'message',
      expect.stringMatching(/6 min, and you have 5 min left today[\s\S]*00:00 UTC/),
    );
    expect(tracker.quotaOf(ADA).usedTodayMin).toBe(25);
  });

  it('refuses a new job before the upload once the minutes are used up', () => {
    const { tracker } = createTracker();
    expect(() => {
      tracker.assertAvailable(ADA);
    }).not.toThrow();

    tracker.forUser(ADA).reserve(30 * MIN);

    expect(() => {
      tracker.assertAvailable(ADA);
    }).toThrow(expect.objectContaining(quotaError));
  });

  it('caps everyone together — admins included — with the global limit', () => {
    const { tracker } = createTracker();
    tracker.forUser(ADA).reserve(30 * MIN);
    tracker.forUser(GRACE).reserve(20 * MIN);

    // Grace has 10 minutes of her own left and the admin has no personal limit — both are held
    // by the global one.
    for (const user of [GRACE, ROOT]) {
      const error = thrown(() => {
        tracker.assertAvailable(user);
      });
      expect(error).toMatchObject(quotaError);
      expect(error).toHaveProperty('message', expect.stringContaining('everyone'));
    }
    expect(tracker.quotaOf(GRACE).remainingTodayMin).toBe(0);
  });

  it('refuses a recording that fits the user but not the global limit', () => {
    const { tracker } = createTracker();
    tracker.forUser(ADA).reserve(30 * MIN);

    const error = thrown(() => tracker.forUser(GRACE).reserve(21 * MIN));
    expect(error).toMatchObject(quotaError);
    expect(error).toHaveProperty('message', expect.stringContaining('everyone'));
  });

  it('gives admins no personal limit', () => {
    const { tracker } = createTracker({ globalDailyMinutes: 1000 });

    tracker.forUser(ROOT).reserve(120 * MIN);

    expect(QuotaSchema.parse(tracker.quotaOf(ROOT))).toMatchObject({
      dailyLimitMin: null,
      usedTodayMin: 120,
      // Still bounded by the global limit.
      remainingTodayMin: 880,
    });
  });

  it('starts from zero on a new UTC day', () => {
    const { tracker, clock } = createTracker();
    tracker.forUser(ADA).reserve(30 * MIN);

    clock.advance(61);

    expect(() => {
      tracker.assertAvailable(ADA);
    }).not.toThrow();
    expect(tracker.quotaOf(ADA)).toMatchObject({
      usedTodayMin: 0,
      remainingTodayMin: 30,
      resetsAt: '2026-10-30T00:00:00.000Z',
    });
  });

  it('does not credit yesterday’s reservation to today', () => {
    const { tracker, clock } = createTracker();
    const reservation = tracker.forUser(ADA).reserve(10 * MIN);
    clock.advance(61);
    tracker.forUser(ADA).reserve(5 * MIN);

    reservation.release();

    expect(tracker.quotaOf(ADA).usedTodayMin).toBe(5);
  });

  it('rounds what is left down, never promising more than there is', () => {
    const { tracker } = createTracker();

    tracker.forUser(ADA).reserve(0.04 * MIN);

    expect(tracker.quotaOf(ADA)).toMatchObject({ usedTodayMin: 0, remainingTodayMin: 29.9 });
  });

  it.each([
    [1, "You have used today's 1 minute."],
    [30, "You have used today's 30 minutes."],
  ])('names a used-up limit of %i in the message', (dailyMinutesPerUser, message) => {
    const { tracker } = createTracker({ dailyMinutesPerUser });
    tracker.forUser(ADA).reserve(dailyMinutesPerUser * MIN);

    expect(() => {
      tracker.assertAvailable(ADA);
    }).toThrow(message);
  });

  it('lets only admins in with a zero personal limit', () => {
    const { tracker } = createTracker({ dailyMinutesPerUser: 0 });

    expect(() => {
      tracker.assertAvailable(ADA);
    }).toThrow(expect.objectContaining(quotaError));
    expect(() => {
      tracker.assertAvailable(ROOT);
    }).not.toThrow();
  });

  describe('seed (usage restored on start)', () => {
    const seed = {
      day: '2026-10-28',
      perUserSec: new Map([
        [ADA.email, 30 * MIN],
        [ROOT.email, 15 * MIN],
      ]),
    };

    it("counts today's restored usage per user and against the global cap", () => {
      const { tracker } = createTracker({ seed });

      expect(tracker.quotaOf(ADA)).toMatchObject({ usedTodayMin: 30, remainingTodayMin: 0 });
      expect(() => {
        tracker.assertAvailable(ADA);
      }).toThrow(expect.objectContaining(quotaError));
      // 45 of the 50 global minutes are gone: an untouched user has 5 left.
      expect(tracker.quotaOf(GRACE)).toMatchObject({ usedTodayMin: 0, remainingTodayMin: 5 });
    });

    it('reports the global usage for the admin page, admins and reservations included', () => {
      const { tracker } = createTracker({ seed });

      tracker.forUser(GRACE).reserve(2.5 * MIN);

      expect(tracker.globalUsage()).toEqual({ limitMin: 50, usedMin: 47.5 });
    });

    it('ignores a seed of another day', () => {
      const { tracker } = createTracker({ seed: { ...seed, day: '2026-10-27' } });

      expect(tracker.quotaOf(ADA)).toMatchObject({ usedTodayMin: 0, remainingTodayMin: 30 });
    });

    it('drops the restored usage at midnight like any other', () => {
      const { tracker, clock } = createTracker({ seed });

      clock.advance(60);

      expect(tracker.quotaOf(ADA)).toMatchObject({ usedTodayMin: 0, remainingTodayMin: 30 });
    });
  });
});
