import { describe, expect, it } from 'vitest';

import { HealthResponseSchema } from './health';

const valid = {
  status: 'ok',
  version: '0.1.0',
  commit: '8f791ec5d0c4b2a1e3f6a7b8c9d0e1f2a3b4c5d6',
  uptimeSec: 42.5,
  timestamp: '2026-10-07T12:00:00.000Z',
};

describe('HealthResponseSchema', () => {
  it('accepts a valid response', () => {
    expect(HealthResponseSchema.parse(valid)).toEqual(valid);
  });

  it('accepts a response without a commit (not built as an image)', () => {
    expect(HealthResponseSchema.parse({ ...valid, commit: null }).commit).toBeNull();
  });

  it('strips unknown keys', () => {
    expect(HealthResponseSchema.parse({ ...valid, extra: true })).toEqual(valid);
  });

  it.each([
    ['status other than "ok"', { status: 'degraded' }],
    ['empty version', { version: '' }],
    ['empty commit', { commit: '' }],
    ['missing commit', { commit: undefined }],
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
