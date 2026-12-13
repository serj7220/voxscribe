import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';

import { HttpError } from '../lib/http-error';

export interface RateLimit {
  limit: number;
  windowMs: number;
}

export interface RateLimitsOptions {
  /** Sign-in starts and dev logins per IP: slows down floods of them and dev-login guessing. */
  auth: RateLimit;
  /** `POST /api/jobs` per user: each job may cost money, even within the daily minutes. */
  createJob: RateLimit;
  /** `POST /api/access-requests` per user: a request is kept for admins to read. */
  accessRequest: RateLimit;
  /** Every `/api` request per IP: a ceiling for anything else (polling loops, scripts). */
  api: RateLimit;
}

export const DEFAULT_RATE_LIMITS: RateLimitsOptions = {
  auth: { limit: 20, windowMs: 15 * 60 * 1000 },
  createJob: { limit: 10, windowMs: 60 * 60 * 1000 },
  accessRequest: { limit: 3, windowMs: 24 * 60 * 60 * 1000 },
  api: { limit: 300, windowMs: 5 * 60 * 1000 },
};

export interface RateLimits {
  auth: RequestHandler;
  createJob: RequestHandler;
  accessRequest: RequestHandler;
  api: RequestHandler;
}

/** The SPA's login page explains `?error=RATE_LIMITED`. */
const RATE_LIMITED_LOGIN_PATH = '/login?error=RATE_LIMITED';

interface LimiterOptions {
  message: string;
  keyGenerator?: (req: Request) => string;
  /** A browser navigation here (the sign-in start is a full page load) gets the login page. */
  sendBrowsersToLogin?: boolean;
}

function limiter(
  { limit, windowMs }: RateLimit,
  { message, keyGenerator, sendBrowsersToLogin = false }: LimiterOptions,
): RequestHandler {
  return rateLimit({
    limit,
    windowMs,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(keyGenerator && { keyGenerator }),
    handler: (req, res, next) => {
      if (sendBrowsersToLogin && req.method === 'GET' && req.accepts(['json', 'html']) === 'html') {
        res.redirect(302, RATE_LIMITED_LOGIN_PATH);
        return;
      }
      next(new HttpError(429, 'RATE_LIMITED', message));
    },
  });
}

/**
 * In-memory counters (express-rate-limit's MemoryStore): one server, no Redis. Keyed by
 * `req.ip` by default, which is the client's address only with `trust proxy` set right behind
 * a proxy (M5) — otherwise every user shares the proxy's address and one bucket. The job limit
 * is keyed by user, so it holds for users behind the same NAT and for one user on many IPs.
 *
 * Over the limit → 429 `RATE_LIMITED` in the `ApiError` shape, with `RateLimit` / `Retry-After`
 * headers (IETF draft 8) that tell the client when to try again. A browser that navigated to a
 * sign-in start goes to `/login?error=RATE_LIMITED` instead.
 */
export function createRateLimits(options: RateLimitsOptions = DEFAULT_RATE_LIMITS): RateLimits {
  return {
    auth: limiter(options.auth, {
      message: 'Too many sign-in attempts. Please wait and try again.',
      sendBrowsersToLogin: true,
    }),
    createJob: limiter(options.createJob, {
      message: 'You have started too many jobs in a short time. Please wait and try again.',
      // Runs after `requireAllowed`, so there is always a user here.
      keyGenerator: (req) => req.user?.id ?? 'anonymous',
    }),
    accessRequest: limiter(options.accessRequest, {
      message: 'You have sent several access requests today. Please wait for an answer.',
      // Runs after `requireAuth`. In memory: a restart resets it — one pending request per
      // email already keeps the list short.
      keyGenerator: (req) => req.user?.id ?? 'anonymous',
    }),
    api: limiter(options.api, { message: 'Too many requests. Please wait and try again.' }),
  };
}
