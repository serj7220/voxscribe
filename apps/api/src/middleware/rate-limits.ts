import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';

import { HttpError } from '../lib/http-error';

export interface RateLimit {
  limit: number;
  windowMs: number;
}

export interface RateLimitsOptions {
  /** `/api/auth/*` per IP: slows down floods of sign-in starts and dev-login guessing. */
  auth: RateLimit;
  /** `POST /api/jobs` per user: each job may cost money, even within the daily minutes. */
  createJob: RateLimit;
  /** Every `/api` request per IP: a ceiling for anything else (polling loops, scripts). */
  api: RateLimit;
}

export const DEFAULT_RATE_LIMITS: RateLimitsOptions = {
  auth: { limit: 20, windowMs: 15 * 60 * 1000 },
  createJob: { limit: 10, windowMs: 60 * 60 * 1000 },
  api: { limit: 300, windowMs: 5 * 60 * 1000 },
};

export interface RateLimits {
  auth: RequestHandler;
  createJob: RequestHandler;
  api: RequestHandler;
}

function limiter(
  { limit, windowMs }: RateLimit,
  message: string,
  keyGenerator?: (req: Request) => string,
): RequestHandler {
  return rateLimit({
    limit,
    windowMs,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(keyGenerator && { keyGenerator }),
    handler: (_req, _res, next) => {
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
 * headers (IETF draft 8) that tell the client when to try again.
 */
export function createRateLimits(options: RateLimitsOptions = DEFAULT_RATE_LIMITS): RateLimits {
  return {
    auth: limiter(options.auth, 'Too many sign-in attempts. Please wait and try again.'),
    createJob: limiter(
      options.createJob,
      'You have started too many jobs in a short time. Please wait and try again.',
      // Runs after `requireAllowed`, so there is always a user here.
      (req) => req.user?.id ?? 'anonymous',
    ),
    api: limiter(options.api, 'Too many requests. Please wait and try again.'),
  };
}
