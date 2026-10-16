import { MAX_TRANSCRIPTION_BYTES } from '@voxscribe/shared';
import express, { type Express } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

import { errorHandler } from './middleware/error-handler';
import { notFound } from './middleware/not-found';
import { getRequestId, requestId } from './middleware/request-id';
import type { LlmProvider } from './providers/llm';
import type { TranscriptionProvider } from './providers/transcription';
import { createHealthRouter } from './routes/health';
import { createTranscribeRouter } from './routes/transcribe';
import type { ProcessMediaDeps } from './services/process-media';

export interface AppOptions {
  logger: Logger;
  version: string;
  transcriptionProvider: TranscriptionProvider;
  llmProvider: LlmProvider;
  /** LLM step settings (from env in `server.ts`). */
  llm: ProcessMediaDeps['llm'];
  /** Upload size limit; tests lower it to check the 413 path without huge buffers. */
  maxUploadBytes?: number;
}

/**
 * Builds the Express app without listening, so tests can drive it with supertest.
 * Dependencies are passed in explicitly — tests inject fake providers. The whole `Env` is not
 * passed on purpose: the app gets only what it uses, and tests don't have to build an env.
 */
export function createApp({
  logger,
  version,
  transcriptionProvider,
  llmProvider,
  llm,
  maxUploadBytes = MAX_TRANSCRIPTION_BYTES,
}: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => getRequestId(req) ?? 'unknown' }));

  app.use('/api', createHealthRouter({ version }));
  app.use(
    '/api',
    createTranscribeRouter({ transcriptionProvider, llmProvider, llm, maxUploadBytes }),
  );

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
