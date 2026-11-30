import type { User } from '@voxscribe/shared';
import type { Request, RequestHandler } from 'express';

import type { AccessControl } from '../auth/access';
import type { Sessions } from '../auth/session';
import { HttpError } from '../lib/http-error';

declare global {
  // Express's own extension point for `req` (`@types/express`); must be a namespace.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by `loadUser` from the session cookie; absent for an anonymous request. */
      user?: User;
    }
  }
}

/**
 * Reads the session cookie into `req.user`. Never rejects: the `require*` guards do that.
 *
 * Role and access are recomputed on every request instead of trusting what the cookie was issued
 * with: an email revoked on the admin page (or removed from `ALLOWED_EMAILS`) is locked out on
 * its next request, not when its session expires days later; one added there gets in without
 * signing in again. Cheap — a few lookups in memory.
 */
export function loadUser(sessions: Sessions, access: AccessControl): RequestHandler {
  return async (req, res, next) => {
    const user = await sessions.read(req, res, req.log);
    if (user) {
      req.user = { ...user, ...access.resolve(user.email) };
    }
    next();
  };
}

const unauthenticated = () => new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.');

/** 401 unless someone is signed in. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.user) {
    throw unauthenticated();
  }
  next();
};

/** 401 for nobody, 403 for a signed-in user who is not on the allowlist. */
export const requireAllowed: RequestHandler = (req, _res, next) => {
  if (!req.user) {
    throw unauthenticated();
  }
  if (!req.user.allowed) {
    throw new HttpError(403, 'NOT_ALLOWED', 'Your account does not have access.');
  }
  next();
};

/** 401 for nobody, 403 for anyone but an admin. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user) {
    throw unauthenticated();
  }
  if (req.user.role !== 'admin') {
    throw new HttpError(403, 'NOT_ALLOWED', 'Only admins can do this.');
  }
  next();
};

/** For a route behind `requireAuth`, `requireAllowed` or `requireAdmin`: only narrows the type. */
export function signedInUser(req: Request): User {
  if (!req.user) {
    throw new Error('A guarded route ran without its auth guard');
  }
  return req.user;
}
