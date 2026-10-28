import { describe, expect, it } from 'vitest';

import { ConfigResponseSchema } from './config';

describe('ConfigResponseSchema', () => {
  it.each([60, 1800, 3600])('accepts a limit of %i s', (maxMediaDurationSec) => {
    expect(ConfigResponseSchema.parse({ maxMediaDurationSec })).toEqual({ maxMediaDurationSec });
  });

  it.each([
    ['zero', 0],
    ['a fraction', 90.5],
    ['more than the hard limit', 3601],
    ['a string', '3600'],
  ])('rejects %s', (_case, maxMediaDurationSec) => {
    expect(ConfigResponseSchema.safeParse({ maxMediaDurationSec }).success).toBe(false);
  });
});
