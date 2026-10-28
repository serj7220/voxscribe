import type { IncomingMessage, ServerResponse } from 'node:http';

import { AuthProviderIdSchema } from '@voxscribe/shared';
import { getIronSession, type SessionOptions } from 'iron-session';
import { z } from 'zod';

/** Long enough to type a password and pass MFA; short enough that a stale one is useless. */
const TRANSACTION_TTL_SEC = 10 * 60;

/**
 * One sign-in in progress, between the redirect to the provider and its redirect back. Kept in
 * its own short-lived encrypted cookie: the callback must find the same values it started with,
 * and no server-side store exists.
 */
const LoginTransactionSchema = z.object({
  provider: AuthProviderIdSchema.exclude(['dev']),
  /** Echoed back by the provider: the callback belongs to a sign-in this browser started. */
  state: z.string().min(1),
  /** Inside the id_token (OIDC): the token was issued for this sign-in, not replayed. */
  nonce: z.string().min(1),
  /** PKCE: only who started the sign-in can exchange the code. */
  codeVerifier: z.string().min(1),
  returnTo: z.string().startsWith('/'),
});

export type LoginTransaction = z.infer<typeof LoginTransactionSchema>;

export interface LoginTransactions {
  /** Starts a sign-in; a newer one in the same browser replaces it. */
  begin(req: IncomingMessage, res: ServerResponse, transaction: LoginTransaction): Promise<void>;
  /** The sign-in in progress, if any — and clears it: a callback can be processed once. */
  take(req: IncomingMessage, res: ServerResponse): Promise<LoginTransaction | undefined>;
}

export interface LoginTransactionsOptions {
  secret: string;
  secure: boolean;
}

export function createLoginTransactions({
  secret,
  secure,
}: LoginTransactionsOptions): LoginTransactions {
  const options: SessionOptions = {
    cookieName: secure ? '__Host-vx_login' : 'vx_login',
    password: secret,
    ttl: TRANSACTION_TTL_SEC,
    // `Lax` is what lets it come back: the provider's redirect to our callback is a cross-site
    // top-level GET, which `Strict` would send without cookies.
    cookieOptions: { httpOnly: true, secure, sameSite: 'lax', path: '/' },
  };

  return {
    async begin(req, res, transaction) {
      const cookie = await getIronSession<LoginTransaction>(req, res, options);
      Object.assign(cookie, LoginTransactionSchema.parse(transaction));
      await cookie.save();
    },

    async take(req, res) {
      const cookie = await getIronSession<LoginTransaction>(req, res, options);
      const parsed = LoginTransactionSchema.safeParse({ ...cookie });
      cookie.destroy();
      return parsed.success ? parsed.data : undefined;
    },
  };
}
