import { z } from 'zod';

/**
 * Where a user signed in. `dev` is the local dev login (`AUTH_MODE=dev`) — the server refuses
 * to start with it in production, so a `dev` user never exists there.
 */
export const AUTH_PROVIDER_IDS = ['oidc', 'dev'] as const;

export const AuthProviderIdSchema = z.enum(AUTH_PROVIDER_IDS);

export type AuthProviderId = z.infer<typeof AuthProviderIdSchema>;

/** A sign-in option on the login page. */
export const AuthProviderSchema = z.object({
  id: AuthProviderIdSchema,
  /** Button text, e.g. `Auth0`. */
  label: z.string().min(1),
});

export type AuthProvider = z.infer<typeof AuthProviderSchema>;

/** Response of `GET /api/auth/providers`: only the providers configured on this server. */
export const AuthProvidersResponseSchema = z.object({
  providers: z.array(AuthProviderSchema),
});

export type AuthProvidersResponse = z.infer<typeof AuthProvidersResponseSchema>;

/**
 * `${provider}:${subject}` — the provider's own stable id for the account. Never the email: an
 * email can change hands or move between accounts, and the same email at two providers is two users.
 */
export const UserIdSchema = z.templateLiteral([AuthProviderIdSchema, ':', z.string().min(1)]);

export type UserId = z.infer<typeof UserIdSchema>;

export const USER_ROLES = ['user', 'admin'] as const;

export const UserRoleSchema = z.enum(USER_ROLES);

export type UserRole = z.infer<typeof UserRoleSchema>;

/** The signed-in user, as the browser sees it. Role and access are decided by the server at login. */
export const UserSchema = z
  .object({
    id: UserIdSchema,
    provider: AuthProviderIdSchema,
    /** Verified by the provider — unverified emails can't sign in. */
    email: z.email(),
    /** Display name; the server falls back to the email or login when the provider has none. */
    name: z.string().min(1),
    /** HTTPS only: the URL goes straight into an `<img src>`. */
    avatarUrl: z.url({ protocol: /^https$/ }).optional(),
    role: UserRoleSchema,
    /**
     * On the allowlist. A user who is not still gets a session, so the UI can say who they are
     * signed in as and how to ask for access.
     */
    allowed: z.boolean(),
  })
  .superRefine((user, ctx) => {
    if (!user.id.startsWith(`${user.provider}:`)) {
      ctx.addIssue({
        code: 'custom',
        path: ['id'],
        message: 'The id must start with the provider.',
      });
    }
    if (user.role === 'admin' && !user.allowed) {
      ctx.addIssue({ code: 'custom', path: ['allowed'], message: 'Admins are always allowed.' });
    }
  });

export type User = z.infer<typeof UserSchema>;

const minutes = z.number().nonnegative();

/**
 * Today's transcription budget in minutes of audio (fractional: recordings aren't whole minutes).
 * The day is a UTC day.
 */
export const QuotaSchema = z
  .object({
    /** The user's own daily limit; `null` = no personal limit (admins). */
    dailyLimitMin: minutes.nullable(),
    usedTodayMin: minutes,
    /**
     * What can still be used today — may be less than `dailyLimitMin - usedTodayMin` when the
     * server-wide daily cap is closer. `null` = unlimited.
     */
    remainingTodayMin: minutes.nullable(),
    /** Next 00:00 UTC. */
    resetsAt: z.iso.datetime(),
  })
  .superRefine((quota, ctx) => {
    if (quota.dailyLimitMin === null) {
      return;
    }
    if (quota.remainingTodayMin === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['remainingTodayMin'],
        message: 'A limited user cannot have unlimited minutes left.',
      });
    } else if (quota.remainingTodayMin > quota.dailyLimitMin) {
      ctx.addIssue({
        code: 'custom',
        path: ['remainingTodayMin'],
        message: '`remainingTodayMin` cannot exceed `dailyLimitMin`.',
      });
    }
  });

export type Quota = z.infer<typeof QuotaSchema>;

/**
 * Body of `POST /api/auth/dev-login` — signs in without a provider (`AUTH_MODE=dev` only), for
 * local work and e2e tests. Allowlist and admin rules apply as for a real sign-in.
 */
export const DevLoginRequestSchema = z.object({
  email: z.email(),
  name: z.string().trim().min(1).max(100),
});

export type DevLoginRequest = z.infer<typeof DevLoginRequestSchema>;

/**
 * Response of `GET /api/me` — never a 401: the SPA asks "who am I?" on start and gets
 * `user: null` when nobody is signed in.
 */
export const MeResponseSchema = z
  .object({
    user: UserSchema.nullable(),
    /** Only for a signed-in user. */
    quota: QuotaSchema.optional(),
  })
  .superRefine((me, ctx) => {
    if (me.user === null && me.quota !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['quota'], message: 'Nobody is signed in.' });
    }
  });

export type MeResponse = z.infer<typeof MeResponseSchema>;

/**
 * Response of `POST /api/auth/logout`. Our session is already gone; the browser navigates to
 * `redirectTo` — the IdP's logout page (https), which ends the IdP session too and returns to our
 * `/login`, or our own path when there is no IdP session to end (dev login).
 */
export const LogoutResponseSchema = z.object({
  redirectTo: z.union([
    // Our own path; `//host` would be another site.
    z.string().regex(/^\/(?!\/)/, 'A path on this site.'),
    z.url({ protocol: /^https$/ }),
  ]),
});

export type LogoutResponse = z.infer<typeof LogoutResponseSchema>;
