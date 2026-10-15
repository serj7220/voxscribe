import packageJson from '../package.json' with { type: 'json' };
import { createApp } from './app';
import { loadEnv } from './config/env';
import { createLogger } from './lib/logger';
import { createLlmProvider } from './providers/llm';
import { createTranscriptionProvider } from './providers/transcription';

const SHUTDOWN_TIMEOUT_MS = 10_000;

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });
const transcriptionProvider = createTranscriptionProvider(env);
const llmProvider = createLlmProvider(env);
const app = createApp({
  logger,
  version: packageJson.version,
  transcriptionProvider,
  llmProvider,
  llm: {
    maxOutputTokens: env.LLM_MAX_OUTPUT_TOKENS,
    chunkChars: env.TRANSLATION_CHUNK_CHARS,
    concurrency: env.TRANSLATION_CONCURRENCY,
  },
});

const server = app.listen(env.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'Failed to start the server');
    process.exit(1);
  }
  logger.info(
    {
      transcription: { provider: env.TRANSCRIPTION_PROVIDER, model: transcriptionProvider.model },
      llm: { provider: env.LLM_PROVIDER, model: llmProvider.model },
    },
    `API listening on http://localhost:${env.PORT}`,
  );
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info({ signal }, 'Shutting down');

  // Stop accepting new connections and let in-flight requests finish.
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'Error during shutdown');
      process.exit(1);
    }
    process.exit(0);
  });

  // Don't hang forever on slow requests; unref() so the timer itself doesn't keep the process alive.
  setTimeout(() => {
    logger.warn('Forced shutdown after timeout');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
