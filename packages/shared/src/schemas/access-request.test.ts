import { describe, expect, it } from 'vitest';

import {
  ACCESS_REQUEST_NOTE_MAX,
  AccessRequestCreateSchema,
  AccessRequestSchema,
} from './access-request';

describe('AccessRequestCreateSchema', () => {
  it('accepts a request without a note', () => {
    expect(AccessRequestCreateSchema.parse({})).toEqual({});
  });

  it('trims the note, keeps line breaks and turns Windows ones into \\n', () => {
    expect(AccessRequestCreateSchema.parse({ note: '  Hi,\r\nI teach French.\tThanks  ' })).toEqual(
      { note: 'Hi,\nI teach French.\tThanks' },
    );
  });

  it('treats an empty or blank note as none', () => {
    expect(AccessRequestCreateSchema.parse({ note: '   \n ' })).toEqual({ note: undefined });
  });

  it(`refuses a note over ${String(ACCESS_REQUEST_NOTE_MAX)} characters (after trimming)`, () => {
    expect(
      AccessRequestCreateSchema.safeParse({ note: `  ${'a'.repeat(ACCESS_REQUEST_NOTE_MAX)}  ` })
        .success,
    ).toBe(true);
    const result = AccessRequestCreateSchema.safeParse({
      note: 'a'.repeat(ACCESS_REQUEST_NOTE_MAX + 1),
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/300 characters or fewer/);
  });

  it.each([
    ['a NUL byte', 'hi\u0000there'],
    ['an escape sequence', 'hi \u001B[31mred'],
    ['a DEL', 'hi\u007F'],
  ])('refuses %s', (_, note) => {
    const result = AccessRequestCreateSchema.safeParse({ note });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('The note can only contain plain text.');
  });

  it('allows markup-looking text: it is shown as text, never as HTML', () => {
    expect(AccessRequestCreateSchema.parse({ note: 'I <3 <b>this</b>' })).toEqual({
      note: 'I <3 <b>this</b>',
    });
  });
});

describe('AccessRequestSchema', () => {
  it('needs a lowercase email and a UTC time', () => {
    expect(
      AccessRequestSchema.safeParse({
        email: 'ada@example.com',
        requestedAt: '2026-12-13T10:00:00Z',
      }).success,
    ).toBe(true);
    expect(
      AccessRequestSchema.safeParse({
        email: 'Ada@Example.com',
        requestedAt: '2026-12-13T10:00:00Z',
      }).success,
    ).toBe(false);
  });
});
