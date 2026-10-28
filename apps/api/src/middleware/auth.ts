import type { User } from '@voxscribe/shared';
import type { RequestHandler } from 'express';

import { type AccessLists, resolveAccess } from '../auth/access';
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
 * Role and access are recomputed from the current lists on every request instead of trusting
 * what the cookie was issued with: removing someone from `ALLOWED_EMAILS` (and restarting) locks
 * them out at once, not when their session expires days later. Cheap — a few array lookups.
 */
export function loadUser(sessions: Sessions, access: AccessLists): RequestHandler {
  return async (req, res, next) => {
    const user = await sessions.read(req, res, req.log);
    if (user) {
      req.user = { ...user, ...resolveAccess(user.email, access) };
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
