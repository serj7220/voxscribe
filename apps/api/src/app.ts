import { MAX_SERVER_UPLOAD_BYTES } from '@voxscribe/shared';
import express, { type Express } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

import type { Jobs } from './jobs';
import { errorHandler } from './middleware/error-handler';
import { notFound } from './middleware/not-found';
import { getRequestId, requestId } from './middleware/request-id';
import { createHealthRouter } from './routes/health';
import { createJobsRouter } from './routes/jobs';

export interface AppOptions {
  logger: Logger;
  version: string;
  /**
   * Job store and runner (`createJobs`) — they hold the providers and the media tools. Created by
   * the caller, which also shuts them down.
   */
  jobs: Jobs;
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
  jobs,
  maxUploadBytes = MAX_SERVER_UPLOAD_BYTES,
  tempDir,
  sseHeartbeatMs,
}: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => getRequestId(req) ?? 'unknown' }));

  app.use('/api', createHealthRouter({ version }));
  app.use(
    '/api',
    createJobsRouter({
      ...jobs,
      maxUploadBytes,
      ...(tempDir !== undefined && { tempDir }),
      ...(sseHeartbeatMs !== undefined && { heartbeatMs: sseHeartbeatMs }),
    }),
  );

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
