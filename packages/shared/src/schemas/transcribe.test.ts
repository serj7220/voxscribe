import { describe, expect, it } from 'vitest';

import { TranscribeResponseSchema } from './transcribe';

const valid = { text: 'Hello, world.', model: 'gpt-4o-transcribe', processingMs: 1234 };

describe('TranscribeResponseSchema', () => {
  it('accepts a valid response', () => {
    expect(TranscribeResponseSchema.parse(valid)).toEqual(valid);
  });

  it('accepts an empty transcript', () => {
    expect(TranscribeResponseSchema.parse({ ...valid, text: '' })).toEqual({ ...valid, text: '' });
  });

  it.each([
    ['an empty model', { model: '' }],
    ['negative processing time', { processingMs: -1 }],
    ['fractional processing time', { processingMs: 12.5 }],
    ['a non-string text', { text: null }],
  ])('rejects %s', (_case, override) => {
    expect(TranscribeResponseSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});
