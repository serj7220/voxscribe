import type { IncomingMessage, ServerResponse } from 'node:http';

import { type User, UserSchema } from '@voxscribe/shared';
import { getIronSession, type SessionOptions } from 'iron-session';
import type { Logger } from 'pino';
import { z } from 'zod';

/**
 * What the session cookie holds: who signed in and when — no provider tokens. We never call a
 * provider's API after sign-in, so keeping its tokens would only add something to steal.
 * The cookie is encrypted, so the email and name are not readable in the browser either.
 */
const SessionDataSchema = z.object({
  user: UserSchema,
  /** `Date.now()` at sign-in: iron-session v9 refuses `Date` objects. */
  issuedAt: z.number().int().positive(),
  /** The IdP's session id (`sid`), so logout can end that session too. Not a token. */
  idpSessionId: z.string().min(1).optional(),
});

type SessionData = z.infer<typeof SessionDataSchema>;

/** What logout needs from the session it ended. */
export type EndedSession = Pick<SessionData, 'user' | 'idpSessionId'>;

export interface SessionsOptions {
  /** `SESSION_SECRET`, at least 32 characters (iron-session requires it). */
  secret: string;
  ttlHours: number;
  /** Production: `Secure` cookie under a `__Host-` name. Plain HTTP on localhost can't set either. */
  secure: boolean;
}

export interface Sessions {
  readonly cookieName: string;
  /** The signed-in user, or `undefined` for no, expired, tampered or outdated cookie. */
  read(req: IncomingMessage, res: ServerResponse, log: Logger): Promise<User | undefined>;
  /** Signs the user in: a new cookie replaces whatever was there. */
  start(
    req: IncomingMessage,
    res: ServerResponse,
    user: User,
    idpSessionId?: string,
  ): Promise<void>;
  /** Signs out: clears the cookie, returns what it held (`undefined`: nobody, or unreadable). */
  end(req: IncomingMessage, res: ServerResponse): Promise<EndedSession | undefined>;
}

/**
 * Sessions in an encrypted, signed cookie (iron-session) instead of a server-side store
 * (`express-session`): there is no database, and its MemoryStore loses every session on a
 * restart (and warns against itself in production). The price: a session can't be revoked
 * before it expires — hence a short TTL, and rotating `SESSION_SECRET` signs everyone out.
 */
export function createSessions({ secret, ttlHours, secure }: SessionsOptions): Sessions {
  // `__Host-` makes the browser refuse the cookie unless it is Secure, has `Path=/` and no
  // `Domain` — so a subdomain can't set or overwrite it.
  const cookieName = secure ? '__Host-vx_session' : 'vx_session';
  const options = (log?: Logger): SessionOptions => ({
    cookieName,
    password: secret,
    ttl: ttlHours * 60 * 60,
    cookieOptions: {
      httpOnly: true,
      secure,
      // Not `Strict`: sign-in ends with the provider redirecting back to us — a cross-site
      // top-level navigation, which must carry our cookies. `Lax` still keeps them off
      // cross-site POSTs, which (with the Origin check) is what CSRF needs.
      sameSite: 'lax',
      path: '/',
    },
    ...(log && {
      onUnsealError: (reason, error) => {
        // `expired` is how sessions end; the others may be tampering or a botched secret rotation.
        if (reason !== 'expired') {
          log.warn({ reason, err: error }, 'Session cookie rejected');
        }
      },
    }),
  });

  return {
    cookieName,

    async read(req, res, log) {
      const session = await getIronSession<SessionData>(req, res, options(log));
      // No cookie, or one that couldn't be unsealed: an empty session (`save`/`destroy` are
      // not enumerable, so only data keys count).
      if (Object.keys(session).length === 0) {
        return undefined;
      }
      // A cookie written by an older version of the app may decrypt into an older shape.
      const parsed = SessionDataSchema.safeParse({
        user: session.user,
        issuedAt: session.issuedAt,
      });
      if (!parsed.success) {
        log.warn('Session cookie with an outdated shape — signing out');
        session.destroy();
        return undefined;
      }
      return parsed.data.user;
    },

    async start(req, res, user, idpSessionId) {
      const session = await getIronSession<SessionData>(req, res, options());
      session.user = user;
      session.issuedAt = Date.now();
      // A new cookie replaces the old one, but the object may still carry its fields.
      if (idpSessionId === undefined) {
        delete session.idpSessionId;
      } else {
        session.idpSessionId = idpSessionId;
      }
      await session.save();
    },

    async end(req, res) {
      const session = await getIronSession<SessionData>(req, res, options());
      const parsed = SessionDataSchema.safeParse({
        user: session.user,
        issuedAt: session.issuedAt,
        idpSessionId: session.idpSessionId,
      });
      session.destroy();
      if (!parsed.success) {
        return undefined;
      }
      const { user, idpSessionId } = parsed.data;
      return { user, ...(idpSessionId !== undefined && { idpSessionId }) };
    },
  };
}
