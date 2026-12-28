import {
  DEFAULT_AUDIT_RETENTION_MONTHS,
  MAX_MEDIA_DURATION_SEC,
  MAX_SERVER_UPLOAD_BYTES,
} from '@voxscribe/shared';
import express, { type Express, type Request, type Response } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

import type { AccessManager } from './access/access-manager';
import { createAccessRouter } from './access/routes';
import type { AdminStats } from './admin/admin-stats';
import { createAdminRouter } from './admin/routes';
import { createDevLoginRouter } from './auth/dev-login';
import type { AuthProvider } from './auth/providers';
import { createAuthRouter } from './auth/routes';
import type { Sessions } from './auth/session';
import type { LoginTransactions } from './auth/transaction';
import type { QuotaTracker } from './budget/quota';
import type { Jobs } from './jobs';
import { serializeRequest, serializeResponse } from './lib/log-serializers';
import { loadUser } from './middleware/auth';
import { errorHandler } from './middleware/error-handler';
import { notFound } from './middleware/not-found';
import { originCheck } from './middleware/origin-check';
import { createRateLimits, type RateLimitsOptions } from './middleware/rate-limits';
import { getRequestId, requestId } from './middleware/request-id';
import { createConfigRouter } from './routes/config';
import { createHealthRouter } from './routes/health';
import { createJobsRouter } from './routes/jobs';

export interface AuthOptions {
  /** `APP_ORIGIN`: the only origin allowed to send state-changing requests. */
  appOrigin: string;
  sessions: Sessions;
  transactions: LoginTransactions;
  /** The configured sign-in providers (tests pass fakes). */
  providers: readonly AuthProvider[];
  /** `dev` mounts `POST /api/auth/dev-login`; the env schema refuses it in production. */
  mode: 'oidc' | 'dev';
  /** The allowlist: the config plus the admin page (`createAccessManager`). */
  access: AccessManager;
}

export interface AppOptions {
  logger: Logger;
  version: string;
  /** Git commit of the running image (`GIT_SHA`), shown by `GET /api/health`. */
  commit?: string | undefined;
  auth: AuthOptions;
  /**
   * Job store and runner (`createJobs`) — they hold the providers and the media tools. Created by
   * the caller, which also shuts them down.
   */
  jobs: Jobs;
  /** Daily minutes per user and for everyone (`createQuotaTracker`). */
  quota: QuotaTracker;
  /**
   * The admin page's numbers (`createAdminStats`); without them the admin read routes aren't
   * mounted — only tests leave them out.
   */
  adminStats?: AdminStats;
  /** Defaults to `DEFAULT_RATE_LIMITS`; tests lower them to reach a 429. */
  rateLimits?: RateLimitsOptions;
  /**
   * Express `trust proxy` (`TRUST_PROXY`). Behind Caddy/Cloudflare (M5) the TCP peer is the proxy,
   * so without it `req.ip` — and every per-IP rate limit — would be the proxy for all users. With
   * it, Express reads the client from `X-Forwarded-For`, but only as far as the trusted hops go:
   * trusting it blindly would let any client pick its own IP and dodge the limits.
   */
  trustProxy?: boolean | number | string;
  /** `MAX_MEDIA_DURATION_SEC`, reported by `GET /api/config` (the jobs enforce it themselves). */
  maxMediaDurationSec?: number;
  /** `AUDIT_RETENTION_MONTHS`, reported by `GET /api/config` for the privacy page. */
  auditRetentionMonths?: number;
  /** Upload size limit of `POST /api/jobs`; tests lower it to check the 413 path. */
  maxUploadBytes?: number;
  /** Parent of the per-job temp dirs (`TEMP_DIR`). */
  tempDir?: string | undefined;
  /** SSE heartbeat interval; tests shorten it. */
  sseHeartbeatMs?: number;
}

/**
 * Builds the Express app without listening, so tests can drive it with supertest.
 * Dependencies are passed in explicitly — tests inject fake jobs. The whole `Env` is not
 * passed on purpose: the app gets only what it uses, and tests don't have to build an env.
 */
export function createApp({
  logger,
  version,
  commit,
  auth,
  jobs,
  quota,
  adminStats,
  rateLimits,
  trustProxy = false,
  maxMediaDurationSec = MAX_MEDIA_DURATION_SEC,
  auditRetentionMonths = DEFAULT_AUDIT_RETENTION_MONTHS,
  maxUploadBytes = MAX_SERVER_UPLOAD_BYTES,
  tempDir,
  sseHeartbeatMs,
}: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  const limits = createRateLimits(rateLimits);

  app.use(requestId);
  app.use(
    pinoHttp<Request, Response>({
      logger,
      genReqId: (req) => getRequestId(req) ?? 'unknown',
      // The client's address as Express resolved it through `trust proxy` — what the rate limits
      // count. After a deploy it shows whether the proxy chain is trusted right (ADR-0008).
      customProps: (req) => ({ clientIp: req.ip }),
      // The container's health check and the uptime monitor call this every few seconds; the
      // successful calls only matter when debugging. Everything else keeps pino-http's default.
      customLogLevel: (req, res, error) =>
        isSuccessfulHealthCheck(req, res, error) ? 'debug' : 'info',
      serializers: { req: serializeRequest, res: serializeResponse },
    }),
  );

  // For every route, before any of them runs: no route can forget the CSRF check, and every
  // handler (and guard) sees `req.user`.
  app.use('/api', limits.api);
  // Only where a sign-in attempt starts: the login page's provider list, the callback, logout
  // and `/me` are part of every round trip and stay under the general `/api` limit.
  app.use(['/api/auth/login', '/api/auth/dev-login'], limits.auth);
  app.use('/api', originCheck(auth.appOrigin));
  app.use('/api', loadUser(auth.sessions, auth.access));

  app.use('/api', createHealthRouter({ version, commit }));
  app.use('/api', createConfigRouter({ maxMediaDurationSec, auditRetentionMonths }));
  app.use(
    '/api',
    createAuthRouter({
      providers: auth.providers,
      sessions: auth.sessions,
      transactions: auth.transactions,
      access: auth.access,
      appOrigin: auth.appOrigin,
      devLogin: auth.mode === 'dev',
      quota,
    }),
  );
  if (auth.mode === 'dev') {
    app.use('/api', createDevLoginRouter({ sessions: auth.sessions, access: auth.access }));
  }
  app.use(
    '/api',
    createAccessRouter({ access: auth.access, accessRequestLimit: limits.accessRequest }),
  );
  if (adminStats) {
    app.use('/api', createAdminRouter({ stats: adminStats }));
  }
  app.use(
    '/api',
    createJobsRouter({
      ...jobs,
      quota,
      createJobLimit: limits.createJob,
      maxUploadBytes,
      ...(tempDir !== undefined && { tempDir }),
      ...(sseHeartbeatMs !== undefined && { heartbeatMs: sseHeartbeatMs }),
    }),
  );

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

const HEALTH_PATH = '/api/health';

function isSuccessfulHealthCheck(req: Request, res: Response, error: unknown): boolean {
  return (
    error === undefined &&
    req.method === 'GET' &&
    req.originalUrl.split('?')[0] === HEALTH_PATH &&
    res.statusCode < 400
  );
}
