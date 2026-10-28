import { describe, expect, it } from 'vitest';

import { type AccessLists, resolveAccess } from './access';

const lists: AccessLists = {
  allowedEmails: ['ada@example.com'],
  allowedEmailDomains: ['team.dev'],
  adminEmails: ['root@example.com'],
};

describe('resolveAccess', () => {
  it.each([
    ['an admin', 'root@example.com', { role: 'admin', allowed: true }],
    ['a listed email', 'ada@example.com', { role: 'user', allowed: true }],
    ['an email at a listed domain', 'grace@team.dev', { role: 'user', allowed: true }],
    ['an email in another case', 'ADA@Example.COM', { role: 'user', allowed: true }],
    ['an admin in another case', ' Root@Example.com ', { role: 'admin', allowed: true }],
    ['an unknown email', 'eve@example.com', { role: 'user', allowed: false }],
    ['a subdomain of a listed domain', 'eve@evil.team.dev', { role: 'user', allowed: false }],
    [
      'a domain that only ends like a listed one',
      'eve@notteam.dev',
      { role: 'user', allowed: false },
    ],
  ])('resolves %s', (_case, email, expected) => {
    expect(resolveAccess(email, lists)).toEqual(expected);
  });

  it('allows no one when the lists are empty', () => {
    const empty = { allowedEmails: [], allowedEmailDomains: [], adminEmails: [] };
    expect(resolveAccess('ada@example.com', empty)).toEqual({ role: 'user', allowed: false });
  });
});
