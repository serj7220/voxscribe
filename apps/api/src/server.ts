import packageJson from '../package.json' with { type: 'json' };
import { createApp } from './app';
import { loadEnv } from './config/env';
import { createLogger } from './lib/logger';
import { createMediaTools } from './media/ffmpeg';
import { createLlmProvider } from './providers/llm';
import { createTranscriptionProvider } from './providers/transcription';

const SHUTDOWN_TIMEOUT_MS = 10_000;

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });
const transcriptionProvider = createTranscriptionProvider(env);
const llmProvider = createLlmProvider(env);
const mediaTools = createMediaTools({ ffmpegPath: env.FFMPEG_PATH, ffprobePath: env.FFPROBE_PATH });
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

// Not fatal: the browser extracts audio itself, the server copy is only a fallback.
void mediaTools.getVersions().then((versions) => {
  if (versions.ffmpeg && versions.ffprobe) {
    logger.info({ ffmpeg: versions.ffmpeg, ffprobe: versions.ffprobe }, 'ffmpeg found');
  } else {
    logger.warn(
      { ffmpegPath: env.FFMPEG_PATH, ffprobePath: env.FFPROBE_PATH, ...versions },
      'ffmpeg/ffprobe not found — server-side audio extraction is disabled',
    );
  }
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
