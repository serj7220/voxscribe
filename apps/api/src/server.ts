import path from 'node:path';

import packageJson from '../package.json' with { type: 'json' };
import { createAccessManager } from './access/access-manager';
import { createFileAccessStore } from './access/access-store';
import { createFileAccessRequestStore } from './access/request-store';
import { createAdminStats } from './admin/admin-stats';
import { createApp } from './app';
import { createAuditLog } from './audit/audit-log';
import { createAuditReader } from './audit/audit-reader';
import { createFileAuditSink } from './audit/audit-sink';
import { restoreQuotaUsage } from './audit/restore-usage';
import { scheduleAuditRetention } from './audit/retention';
import { createAuthProviders } from './auth/providers';
import { createSessions } from './auth/session';
import { createLoginTransactions } from './auth/transaction';
import { createQuotaTracker } from './budget/quota';
import { loadEnv } from './config/env';
import { createJobs } from './jobs';
import { createLogger } from './lib/logger';
import { createMediaTools } from './media/ffmpeg';
import { createLlmProvider } from './providers/llm';
import { createTranscriptionProvider } from './providers/transcription';

/** After the drain: time for the remaining requests (an upload, a summary) before a forced exit. */
const CLOSE_TIMEOUT_MS = 10_000;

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

// Fails the start-up when the data dir can't be created or this month's file can't be read: a
// server that loses every audit record, or forgets today's quota usage, must not look healthy.
const audit = createAuditLog({
  sink: await createFileAuditSink({ dir: env.AUDIT_DIR }),
  logger,
});
// Before the server listens: no request may see a quota without today's usage.
const auditReader = createAuditReader({ dir: env.AUDIT_DIR });
const restoredUsage = await restoreQuotaUsage({
  dir: env.AUDIT_DIR,
  reader: auditReader,
  logger,
});
const quota = createQuotaTracker({
  dailyMinutesPerUser: env.DAILY_MINUTES_PER_USER,
  globalDailyMinutes: env.GLOBAL_DAILY_MINUTES,
  seed: restoredUsage.seed,
});
// Fails the start-up on a broken access.json (it would lock out everyone it lists) or a broken
// access-requests.json (it would drop the requests).
const access = createAccessManager({
  lists: {
    allowedEmails: env.ALLOWED_EMAILS,
    allowedEmailDomains: env.ALLOWED_EMAIL_DOMAINS,
    adminEmails: env.ADMIN_EMAILS,
  },
  store: await createFileAccessStore({ file: path.join(env.DATA_DIR, 'access.json') }),
  requests: await createFileAccessRequestStore({
    file: path.join(env.DATA_DIR, 'access-requests.json'),
  }),
  audit,
});
const stopRetention = scheduleAuditRetention({
  dir: env.AUDIT_DIR,
  retentionMonths: env.AUDIT_RETENTION_MONTHS,
  logger,
});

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
  audit,
});

const secureCookies = env.NODE_ENV === 'production';
const authProviders = createAuthProviders(env.OIDC, env.APP_ORIGIN);
if (authProviders.length === 0 && env.AUTH_MODE === 'oidc') {
  logger.warn('No sign-in provider is configured (OIDC_*) — nobody can sign in.');
}

const app = createApp({
  logger,
  version: packageJson.version,
  commit: env.GIT_SHA,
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
    access,
  },
  jobs,
  quota,
  adminStats: createAdminStats({ reader: auditReader, audit, quota }),
  trustProxy: env.TRUST_PROXY,
  maxMediaDurationSec: env.MAX_MEDIA_DURATION_SEC,
  auditRetentionMonths: env.AUDIT_RETENTION_MONTHS,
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
      audit: { dir: env.AUDIT_DIR, retentionMonths: env.AUDIT_RETENTION_MONTHS },
      auth: {
        mode: env.AUTH_MODE,
        appOrigin: env.APP_ORIGIN,
        providers: authProviders.map(({ id }) => id),
      },
    },
    `API listening on http://localhost:${env.PORT}`,
  );
});

/**
 * Graceful shutdown: Docker sends SIGTERM on a redeploy (Ctrl+C in `pnpm dev` sends SIGINT; a
 * second Ctrl+C kills the process at once).
 *
 * What a user sees during a deploy: a job that is running keeps streaming its progress and
 * finishes normally if it fits into `SHUTDOWN_GRACE_MS`; one that doesn't — or that was still
 * waiting in the queue — fails with "The server is restarting…" (`SERVER_RESTARTING`). A new job
 * is refused with the same message. Once the new container is up, the user simply tries again.
 */
function shutdown(signal: NodeJS.Signals): void {
  const graceMs = env.SHUTDOWN_GRACE_MS;
  logger.info({ signal, graceMs, jobs: jobs.runner.stats() }, 'Shutting down');

  // Don't hang forever; unref() so the timer itself doesn't keep the process alive.
  setTimeout(() => {
    logger.warn('Forced shutdown after timeout');
    process.exit(1);
  }, graceMs + CLOSE_TIMEOUT_MS).unref();

  // The server keeps listening during the drain: a new job gets a clear 503 from us instead of a
  // proxy error, and the running jobs' event streams stay open until their last event.
  void jobs.runner.drain(graceMs).then(async () => {
    jobs.store.dispose();
    stopRetention();
    // The drained jobs' records are queued last: wait for them before the process ends.
    await audit.flush();
    logger.info('Jobs stopped, closing the server');
    // Stops accepting connections, closes idle keep-alive ones and waits for in-flight requests.
    server.close((error) => {
      if (error) {
        logger.error({ err: error }, 'Error during shutdown');
        process.exit(1);
      }
      process.exit(0);
    });
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
