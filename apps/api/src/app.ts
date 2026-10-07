import express, { type Express } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

import { errorHandler } from './middleware/error-handler';
import { notFound } from './middleware/not-found';
import { getRequestId, requestId } from './middleware/request-id';
import { createHealthRouter } from './routes/health';

export interface AppOptions {
  logger: Logger;
  version: string;
}

/** Builds the Express app without listening, so tests can drive it with supertest. */
export function createApp({ logger, version }: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => getRequestId(req) ?? 'unknown' }));

  app.use('/api', createHealthRouter({ version }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
