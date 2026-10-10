import { describe, expect, it } from 'vitest';

import { API_ERROR_CODES, ApiErrorSchema } from './error';

describe('ApiErrorSchema', () => {
  it('accepts an error with a requestId', () => {
    const body = { error: { code: 'NOT_FOUND', message: 'Route not found', requestId: 'abc-123' } };
    expect(ApiErrorSchema.parse(body)).toEqual(body);
  });

  it('accepts an error without a requestId', () => {
    const body = { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } };
    expect(ApiErrorSchema.parse(body)).toEqual(body);
  });

  it.each(API_ERROR_CODES)('accepts the code %s', (code) => {
    expect(ApiErrorSchema.safeParse({ error: { code, message: 'x' } }).success).toBe(true);
  });

  it.each([
    ['a body without the error envelope', { code: 'NOT_FOUND', message: 'Route not found' }],
    ['an unknown code', { error: { code: 'SOMETHING_ELSE', message: 'x' } }],
    ['an empty code', { error: { code: '', message: 'Route not found' } }],
    ['a missing message', { error: { code: 'NOT_FOUND' } }],
    ['a non-string requestId', { error: { code: 'NOT_FOUND', message: 'x', requestId: 1 } }],
  ])('rejects %s', (_case, body) => {
    expect(ApiErrorSchema.safeParse(body).success).toBe(false);
  });
});
