import { MAX_UPLOAD_BYTES } from '@voxscribe/shared';
import express, { type Express } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

import { errorHandler } from './middleware/error-handler';
import { notFound } from './middleware/not-found';
import { getRequestId, requestId } from './middleware/request-id';
import type { TranscriptionProvider } from './providers/transcription';
import { createHealthRouter } from './routes/health';
import { createTranscribeRouter } from './routes/transcribe';

export interface AppOptions {
  logger: Logger;
  version: string;
  transcriptionProvider: TranscriptionProvider;
  /** Upload size limit; tests lower it to check the 413 path without huge buffers. */
  maxUploadBytes?: number;
}

/**
 * Builds the Express app without listening, so tests can drive it with supertest.
 * Dependencies are passed in explicitly — tests inject a fake transcription provider.
 */
export function createApp({
  logger,
  version,
  transcriptionProvider,
  maxUploadBytes = MAX_UPLOAD_BYTES,
}: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => getRequestId(req) ?? 'unknown' }));

  app.use('/api', createHealthRouter({ version }));
  app.use('/api', createTranscribeRouter({ transcriptionProvider, maxUploadBytes }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
