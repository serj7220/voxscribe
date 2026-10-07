import { describe, expect, it } from 'vitest';

import { HealthResponseSchema } from './health';

const valid = {
  status: 'ok',
  version: '0.1.0',
  uptimeSec: 42.5,
  timestamp: '2026-10-07T12:00:00.000Z',
};

describe('HealthResponseSchema', () => {
  it('accepts a valid response', () => {
    expect(HealthResponseSchema.parse(valid)).toEqual(valid);
  });

  it('strips unknown keys', () => {
    expect(HealthResponseSchema.parse({ ...valid, extra: true })).toEqual(valid);
  });

  it.each([
    ['status other than "ok"', { status: 'degraded' }],
    ['empty version', { version: '' }],
    ['negative uptime', { uptimeSec: -1 }],
    ['non-ISO timestamp', { timestamp: '07.10.2026 12:00' }],
    ['timestamp with offset instead of UTC', { timestamp: '2026-10-07T14:00:00+02:00' }],
  ])('rejects %s', (_case, override) => {
    expect(HealthResponseSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });

  it('rejects a response with missing fields', () => {
    expect(HealthResponseSchema.safeParse({ status: 'ok' }).success).toBe(false);
  });
});
