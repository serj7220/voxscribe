import { describe, expect, it } from 'vitest';

import { ApiErrorSchema } from './error';

describe('ApiErrorSchema', () => {
  it('accepts an error with a requestId', () => {
    const body = { error: { code: 'NOT_FOUND', message: 'Route not found', requestId: 'abc-123' } };
    expect(ApiErrorSchema.parse(body)).toEqual(body);
  });

  it('accepts an error without a requestId', () => {
    const body = { error: { code: 'INTERNAL', message: 'Something went wrong' } };
    expect(ApiErrorSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['a body without the error envelope', { code: 'NOT_FOUND', message: 'Route not found' }],
    ['an empty code', { error: { code: '', message: 'Route not found' } }],
    ['a missing message', { error: { code: 'NOT_FOUND' } }],
    ['a non-string requestId', { error: { code: 'NOT_FOUND', message: 'x', requestId: 1 } }],
  ])('rejects %s', (_case, body) => {
    expect(ApiErrorSchema.safeParse(body).success).toBe(false);
  });
});
