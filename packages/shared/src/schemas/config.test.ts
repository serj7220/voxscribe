import { describe, expect, it } from 'vitest';

import { ConfigResponseSchema } from './config';

const valid = { maxMediaDurationSec: 3600, auditRetentionMonths: 12 };

describe('ConfigResponseSchema', () => {
  it.each([60, 1800, 3600])('accepts a limit of %i s', (maxMediaDurationSec) => {
    const config = { ...valid, maxMediaDurationSec };
    expect(ConfigResponseSchema.parse(config)).toEqual(config);
  });

  it.each([
    ['zero', 0],
    ['a fraction', 90.5],
    ['more than the hard limit', 3601],
    ['a string', '3600'],
  ])('rejects a duration limit of %s', (_case, maxMediaDurationSec) => {
    expect(ConfigResponseSchema.safeParse({ ...valid, maxMediaDurationSec }).success).toBe(false);
  });

  it.each([1, 12, 120])('accepts a retention of %i months', (auditRetentionMonths) => {
    const config = { ...valid, auditRetentionMonths };
    expect(ConfigResponseSchema.parse(config)).toEqual(config);
  });

  it.each([
    ['zero', 0],
    ['a fraction', 1.5],
    ['more than the maximum', 121],
    ['missing', undefined],
  ])('rejects a retention of %s', (_case, auditRetentionMonths) => {
    expect(ConfigResponseSchema.safeParse({ ...valid, auditRetentionMonths }).success).toBe(false);
  });
});
