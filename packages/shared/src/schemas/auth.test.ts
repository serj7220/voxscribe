import { describe, expect, it } from 'vitest';

import {
  AUTH_PROVIDER_IDS,
  AuthProvidersResponseSchema,
  DevLoginRequestSchema,
  LogoutResponseSchema,
  MeResponseSchema,
  QuotaSchema,
  UserIdSchema,
  UserSchema,
} from './auth';

const user = {
  id: 'oidc:auth0|12345',
  provider: 'oidc',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  avatarUrl: 'https://s.gravatar.com/avatar/12345',
  role: 'user',
  allowed: true,
};

const quota = {
  dailyLimitMin: 30,
  usedTodayMin: 7.5,
  remainingTodayMin: 22.5,
  resetsAt: '2026-10-29T00:00:00.000Z',
};

describe('AuthProvidersResponseSchema', () => {
  it('accepts the enabled providers', () => {
    const body = {
      providers: [
        { id: 'oidc', label: 'Auth0' },
        { id: 'dev', label: 'Dev login' },
      ],
    };
    expect(AuthProvidersResponseSchema.parse(body)).toEqual(body);
  });

  it('accepts no providers', () => {
    expect(AuthProvidersResponseSchema.parse({ providers: [] })).toEqual({ providers: [] });
  });

  it.each([
    ['an unknown provider', { providers: [{ id: 'facebook', label: 'Facebook' }] }],
    ['an empty label', { providers: [{ id: 'oidc', label: '' }] }],
  ])('rejects %s', (_case, body) => {
    expect(AuthProvidersResponseSchema.safeParse(body).success).toBe(false);
  });
});

describe('UserIdSchema', () => {
  it.each(AUTH_PROVIDER_IDS)('accepts an id of the %s provider', (provider) => {
    expect(UserIdSchema.safeParse(`${provider}:abc`).success).toBe(true);
  });

  it('keeps colons inside the subject', () => {
    expect(UserIdSchema.safeParse('oidc:urn:example:123').success).toBe(true);
  });

  it.each([
    ['an email', 'ada@example.com'],
    ['an unknown provider', 'facebook:123'],
    ['an empty subject', 'oidc:'],
    ['no provider', ':123'],
  ])('rejects %s', (_case, id) => {
    expect(UserIdSchema.safeParse(id).success).toBe(false);
  });
});

describe('UserSchema', () => {
  it('accepts a signed-in user', () => {
    expect(UserSchema.parse(user)).toEqual(user);
  });

  it('accepts a user without an avatar', () => {
    const { avatarUrl: _avatarUrl, ...withoutAvatar } = user;
    expect(UserSchema.parse(withoutAvatar)).toEqual(withoutAvatar);
  });

  it('accepts a user who is not on the allowlist', () => {
    expect(UserSchema.parse({ ...user, allowed: false }).allowed).toBe(false);
  });

  it('accepts an admin', () => {
    expect(UserSchema.parse({ ...user, role: 'admin' }).role).toBe('admin');
  });

  it.each([
    ['an id of another provider', { ...user, id: 'dev:12345' }],
    ['an admin who is not allowed', { ...user, role: 'admin', allowed: false }],
    ['an invalid email', { ...user, email: 'not-an-email' }],
    ['an empty name', { ...user, name: '' }],
    ['an http avatar', { ...user, avatarUrl: 'http://example.com/a.png' }],
    ['a javascript: avatar', { ...user, avatarUrl: 'javascript:alert(1)' }],
    ['an unknown role', { ...user, role: 'owner' }],
  ])('rejects %s', (_case, body) => {
    expect(UserSchema.safeParse(body).success).toBe(false);
  });
});

describe('QuotaSchema', () => {
  it('accepts a user with minutes left', () => {
    expect(QuotaSchema.parse(quota)).toEqual(quota);
  });

  it('accepts a used-up quota', () => {
    const usedUp = { ...quota, usedTodayMin: 31.2, remainingTodayMin: 0 };
    expect(QuotaSchema.parse(usedUp)).toEqual(usedUp);
  });

  it('accepts less left than the personal limit allows, when the global cap is closer', () => {
    const capped = { ...quota, usedTodayMin: 0, remainingTodayMin: 5 };
    expect(QuotaSchema.parse(capped)).toEqual(capped);
  });

  it('accepts an unlimited user', () => {
    const unlimited = { ...quota, dailyLimitMin: null, remainingTodayMin: null };
    expect(QuotaSchema.parse(unlimited)).toEqual(unlimited);
  });

  it('accepts a user without a personal limit who is held by the global cap', () => {
    const admin = { ...quota, dailyLimitMin: null, remainingTodayMin: 12 };
    expect(QuotaSchema.parse(admin)).toEqual(admin);
  });

  it.each([
    ['unlimited minutes left under a limit', { ...quota, remainingTodayMin: null }],
    ['more left than the limit', { ...quota, remainingTodayMin: 31 }],
    ['negative usage', { ...quota, usedTodayMin: -1 }],
    ['a reset time with an offset', { ...quota, resetsAt: '2026-10-29T00:00:00+02:00' }],
  ])('rejects %s', (_case, body) => {
    expect(QuotaSchema.safeParse(body).success).toBe(false);
  });
});

describe('DevLoginRequestSchema', () => {
  it('accepts an email and a name, trimming the name', () => {
    expect(DevLoginRequestSchema.parse({ email: 'ada@example.com', name: '  Ada ' })).toEqual({
      email: 'ada@example.com',
      name: 'Ada',
    });
  });

  it.each([
    ['an invalid email', { email: 'ada', name: 'Ada' }],
    ['a blank name', { email: 'ada@example.com', name: '   ' }],
    ['a missing name', { email: 'ada@example.com' }],
    ['a name over 100 characters', { email: 'ada@example.com', name: 'a'.repeat(101) }],
  ])('rejects %s', (_case, body) => {
    expect(DevLoginRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe('MeResponseSchema', () => {
  it('accepts an anonymous visitor', () => {
    expect(MeResponseSchema.parse({ user: null })).toEqual({ user: null });
  });

  it('accepts a signed-in user with a quota', () => {
    expect(MeResponseSchema.parse({ user, quota })).toEqual({ user, quota });
  });

  it('accepts a signed-in user without a quota', () => {
    expect(MeResponseSchema.parse({ user })).toEqual({ user });
  });

  it.each([
    ['a quota for an anonymous visitor', { user: null, quota }],
    ['a missing user', {}],
    ['an invalid user', { user: { ...user, email: 'x' } }],
  ])('rejects %s', (_case, body) => {
    expect(MeResponseSchema.safeParse(body).success).toBe(false);
  });
});

describe('LogoutResponseSchema', () => {
  it.each([
    ['our login page', '/login'],
    ['the IdP logout page', 'https://tenant.eu.auth0.com/oidc/logout?client_id=x'],
  ])('accepts %s', (_case, redirectTo) => {
    expect(LogoutResponseSchema.parse({ redirectTo })).toEqual({ redirectTo });
  });

  it.each([
    ['a protocol-relative URL', '//evil.example'],
    ['an http URL', 'http://tenant.eu.auth0.com/oidc/logout'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a relative path', 'login'],
  ])('rejects %s', (_case, redirectTo) => {
    expect(LogoutResponseSchema.safeParse({ redirectTo }).success).toBe(false);
  });
});
