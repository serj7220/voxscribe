import packageJson from '../package.json' with { type: 'json' };
import { createApp } from './app';
import type { AuthProvider } from './auth/providers';
import { createSessions } from './auth/session';
import { createLoginTransactions } from './auth/transaction';
import { createQuotaTracker } from './budget/quota';
import { loadEnv } from './config/env';
import { createJobs } from './jobs';
import { createLogger } from './lib/logger';
import { createMediaTools } from './media/ffmpeg';
import { createLlmProvider } from './providers/llm';
import { createTranscriptionProvider } from './providers/transcription';

const SHUTDOWN_TIMEOUT_MS = 10_000;

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });
const transcriptionProvider = createTranscriptionProvider(env);
const llmProvider = createLlmProvider(env);
const llm = {
  maxOutputTokens: env.LLM_MAX_OUTPUT_TOKENS,
  chunkChars: env.TRANSLATION_CHUNK_CHARS,
  concurrency: env.TRANSLATION_CONCURRENCY,
};

// Checked before the app is built: without ffmpeg the jobs get no media tools and accept only
// small audio. Not fatal — the browser extracts audio itself, the server copy is a fallback.
const tools = createMediaTools({ ffmpegPath: env.FFMPEG_PATH, ffprobePath: env.FFPROBE_PATH });
const versions = await tools.getVersions();
const mediaTools = versions.ffmpeg && versions.ffprobe ? tools : undefined;
if (mediaTools) {
  logger.info({ ffmpeg: versions.ffmpeg, ffprobe: versions.ffprobe }, 'ffmpeg found');
} else {
  logger.warn(
    { ffmpegPath: env.FFMPEG_PATH, ffprobePath: env.FFPROBE_PATH, ...versions },
    'ffmpeg/ffprobe not found — server-side audio extraction is disabled',
  );
}

const jobs = createJobs({
  mediaTools,
  maxSegmentSec: env.TRANSCRIBE_SEGMENT_SEC,
  maxDurationSec: env.MAX_MEDIA_DURATION_SEC,
  transcriptionProvider,
  llmProvider,
  llm,
  maxConcurrentJobs: env.MAX_CONCURRENT_JOBS,
  maxQueuedJobs: env.MAX_QUEUED_JOBS,
  ttlMs: env.JOB_TTL_MS,
  validate: env.NODE_ENV !== 'production',
  logger,
});

const secureCookies = env.NODE_ENV === 'production';
// TODO(M4b Phase 2): the generic OIDC provider from `OIDC_ISSUER`.
const authProviders: AuthProvider[] = [];
if (authProviders.length === 0 && env.AUTH_MODE === 'oidc') {
  logger.warn('No sign-in provider is configured — nobody can sign in.');
}

const app = createApp({
  logger,
  version: packageJson.version,
  auth: {
    appOrigin: env.APP_ORIGIN,
    sessions: createSessions({
      secret: env.SESSION_SECRET,
      ttlHours: env.SESSION_TTL_HOURS,
      secure: secureCookies,
    }),
    transactions: createLoginTransactions({ secret: env.SESSION_SECRET, secure: secureCookies }),
    providers: authProviders,
    mode: env.AUTH_MODE,
    access: {
      allowedEmails: env.ALLOWED_EMAILS,
      allowedEmailDomains: env.ALLOWED_EMAIL_DOMAINS,
      adminEmails: env.ADMIN_EMAILS,
    },
  },
  jobs,
  quota: createQuotaTracker({
    dailyMinutesPerUser: env.DAILY_MINUTES_PER_USER,
    globalDailyMinutes: env.GLOBAL_DAILY_MINUTES,
  }),
  trustProxy: env.TRUST_PROXY,
  maxMediaDurationSec: env.MAX_MEDIA_DURATION_SEC,
  tempDir: env.TEMP_DIR,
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
      auth: {
        mode: env.AUTH_MODE,
        appOrigin: env.APP_ORIGIN,
        providers: authProviders.map(({ id }) => id),
      },
    },
    `API listening on http://localhost:${env.PORT}`,
  );
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info({ signal }, 'Shutting down');

  // Stop accepting new connections and let in-flight requests finish. Jobs are in memory and
  // would be lost anyway: cancel them, so their temp files are removed and their event streams
  // end (an open SSE stream would otherwise keep `close` waiting until the forced exit).
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'Error during shutdown');
      process.exit(1);
    }
    process.exit(0);
  });
  void jobs.runner.cancelAll().then(() => {
    jobs.store.dispose();
  });

  // Don't hang forever on slow requests; unref() so the timer itself doesn't keep the process alive.
  setTimeout(() => {
    logger.warn('Forced shutdown after timeout');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
