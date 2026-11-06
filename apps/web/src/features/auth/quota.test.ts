import type { Quota } from '@voxscribe/shared';
import { describe, expect, it } from 'vitest';

import { describeQuota, formatMinutes, formatResetTime } from './quota';

const quota: Quota = {
  dailyLimitMin: 30,
  usedTodayMin: 22,
  remainingTodayMin: 8,
  resetsAt: '2026-10-18T00:00:00.000Z',
};

describe('formatMinutes', () => {
  it.each([
    [8, '8'],
    [7.5, '7.5'],
    [0, '0'],
    [180, '180'],
  ])('%d → %s', (minutes, text) => {
    expect(formatMinutes(minutes)).toBe(text);
  });
});

describe('formatResetTime', () => {
  it('shows midnight UTC in the given time zone', () => {
    expect(formatResetTime(quota.resetsAt, 'Europe/Berlin')).toMatch(/^0?2:00/);
    expect(formatResetTime(quota.resetsAt, 'UTC')).toMatch(/^(00|12):00/);
  });
});

describe('describeQuota', () => {
  it('names the minutes left of the daily limit', () => {
    expect(describeQuota(quota)).toBe('Today: 8 of 30 min left');
  });

  it('shows what is left even when the server-wide cap makes it less', () => {
    expect(describeQuota({ ...quota, usedTodayMin: 0, remainingTodayMin: 3.2 })).toBe(
      'Today: 3.2 of 30 min left',
    );
  });

  it('has nothing to say without a personal limit', () => {
    expect(
      describeQuota({ ...quota, dailyLimitMin: null, remainingTodayMin: 160 }),
    ).toBeUndefined();
  });
});
