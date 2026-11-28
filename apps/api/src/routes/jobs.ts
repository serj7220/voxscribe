import type { User } from '@voxscribe/shared';
import {
  type CreateJobResponse,
  CreateJobResponseSchema,
  isAcceptedMediaFile,
  type JobEvent,
  JobIdSchema,
  JobSnapshotSchema,
  JobUploadFieldsSchema,
  type SummaryResponse,
  SummaryResponseSchema,
  TranscribeOptionsSchema,
} from '@voxscribe/shared';
import { type Request, type RequestHandler, type Response, Router } from 'express';
import multer from 'multer';

import type { QuotaTracker } from '../budget/quota';
import type { JobRunner } from '../jobs/job-runner';
import { jobNotFoundError, type JobStore, toSnapshot } from '../jobs/job-store';
import type { JobSummarizer } from '../jobs/job-summarizer';
import { isTerminalStatus, type Job } from '../jobs/types';
import { toErrorResponse } from '../lib/error-response';
import { HttpError } from '../lib/http-error';
import { parseRequest } from '../lib/validation';
import { createTempDir, removeTempDir } from '../media/temp-files';
import { requireAllowed } from '../middleware/auth';
import { getRequestId } from '../middleware/request-id';

/** Fixed name of the upload in the job's temp dir: the original name never reaches ffmpeg or the log. */
const UPLOAD_FILE_NAME = 'upload';

/** Proxies drop idle connections (Cloudflare after ~100 s); a comment line every 15 s keeps it open. */
const DEFAULT_HEARTBEAT_MS = 15_000;

export interface JobsRouterOptions {
  store: JobStore;
  runner: JobRunner;
  summarizer: JobSummarizer;
  quota: QuotaTracker;
  /** Per-user limit on new jobs (`POST /api/jobs`), checked before the upload. */
  createJobLimit?: RequestHandler;
  maxUploadBytes: number;
  /** Parent of the per-job temp dirs (`TEMP_DIR`); the OS temp dir by default. */
  tempDir?: string;
  /** Tests shorten it. */
  heartbeatMs?: number;
}

export function createJobsRouter({
  store,
  runner,
  summarizer,
  quota,
  createJobLimit,
  maxUploadBytes,
  tempDir,
  heartbeatMs = DEFAULT_HEARTBEAT_MS,
}: JobsRouterOptions): Router {
  const router = Router();

  // Every jobs route: signed in and on the allowlist. Ownership is checked per job (`findJob`).
  router.use('/jobs', requireAllowed);

  const noLimit: RequestHandler = (_req, _res, next) => {
    next();
  };

  router.post('/jobs', createJobLimit ?? noLimit, async (req, res) => {
    const user = signedInUser(req);
    // Before reading the body: a restarting or full server, or a used-up quota, answers without
    // first receiving up to 95 MB. `submit` and the reservation in the job are the checks that
    // count.
    runner.assertAccepting();
    quota.assertAvailable(user);

    const dir = await createTempDir(tempDir === undefined ? {} : { baseDir: tempDir });
    let submitted = false;
    try {
      await receiveUpload(req, res, dir, maxUploadBytes);
      const { file } = req;
      if (!file) {
        throw new HttpError(400, 'FILE_REQUIRED', 'No file uploaded. Send it in the "file" field.');
      }
      if (!isAcceptedMediaFile({ name: file.originalname, type: file.mimetype })) {
        throw new HttpError(
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          'Unsupported file type. Upload an audio file (MP3, WAV, M4A, WebM, OGG, FLAC) or a video (MP4, MOV, WebM, MKV).',
        );
      }
      const options = parseRequest(TranscribeOptionsSchema, req.body);
      const { extraction } = parseRequest(JobUploadFieldsSchema, req.body);
      const requestId = getRequestId(req);

      const jobId = runner.submit({
        tempDir: dir,
        file: {
          path: file.path,
          originalName: file.originalname,
          mimeType: file.mimetype,
          sizeBytes: file.size,
        },
        options,
        owner: { id: user.id, email: user.email },
        extraction,
        budget: quota.forUser(user),
        ...(requestId !== undefined && { requestId }),
      });
      submitted = true;

      const body: CreateJobResponse = CreateJobResponseSchema.parse({ jobId });
      res.status(202).location(`/api/jobs/${jobId}`).json(body);
    } finally {
      // Until `submit` succeeds the dir is ours: every rejected upload is removed right away.
      if (!submitted) {
        await removeTempDir(dir).catch((error: unknown) => {
          req.log.error({ err: error }, 'Failed to remove the temp dir of a rejected upload');
        });
      }
    }
  });

  router.get('/jobs/:id', (req, res) => {
    const job = findJob(store, req.params.id, signedInUser(req));
    res.json(JobSnapshotSchema.parse(toSnapshot(job)));
  });

  router.get('/jobs/:id/events', (req, res) => {
    const job = findJob(store, req.params.id, signedInUser(req));
    streamEvents(req, res, store, job, heartbeatMs);
  });

  router.delete('/jobs/:id', async (req, res) => {
    // Idempotent: cancelling a finished job changes nothing and is still a success.
    if (!(await runner.cancel(findJob(store, req.params.id, signedInUser(req)).id))) {
      throw jobNotFoundError();
    }
    res.status(204).end();
  });

  // No body: the summary is always of the transcript kept in the job (see `JobSummarizer`).
  router.post('/jobs/:id/summary', async (req, res) => {
    const user = signedInUser(req);
    const jobId = findJob(store, req.params.id, user).id;
    const requestId = getRequestId(req);
    const startedAt = performance.now();
    const requestMs = () => Math.round(performance.now() - startedAt);

    // The client went away before the answer: no one will read the summary.
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) {
        controller.abort();
      }
    });

    try {
      const { response, from, stats } = await summarizer.summarize(jobId, controller.signal, {
        id: user.id,
        email: user.email,
        ...(requestId !== undefined && { requestId }),
      });
      // Never the summary or the transcript — only what the request cost.
      req.log.info(
        {
          jobId,
          summary: {
            from,
            lang: response.lang,
            ...stats,
            ...(from === 'llm' && { usage: response.usage }),
            requestMs: requestMs(),
          },
        },
        'Summary request completed',
      );
      const body: SummaryResponse = SummaryResponseSchema.parse(response);
      res.json(body);
    } catch (error) {
      // The connection is closed: there is no one to answer.
      if (controller.signal.aborted) {
        req.log.info({ jobId, summary: { requestMs: requestMs() } }, 'Summary request aborted');
        return;
      }
      // The stack of a 5xx is logged by pino-http (`res.err`); this line says what it cost.
      const { status, code } = toErrorResponse(error);
      req.log[status >= 500 ? 'warn' : 'info'](
        { jobId, summary: { errorCode: code, requestMs: requestMs() } },
        'Summary request failed',
      );
      throw error;
    }
  });

  return router;
}

/**
 * Server-Sent Events: one JSON `JobEvent` per `data:` line.
 *
 * - The first event is a `snapshot`, so a reconnecting client replaces its state instead of
 *   needing the events it missed.
 * - The stream ends after a terminal event (or right after the snapshot of a finished job).
 * - The listener and the heartbeat are removed on `res` 'close' — when the stream ends or the
 *   client goes away. Not `req` 'close': since Node 16 it fires once the request has been read.
 */
function streamEvents(
  req: Request,
  res: Response,
  store: JobStore,
  job: Job,
  heartbeatMs: number,
): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    // Never cached or transformed (e.g. compressed and buffered) by a proxy or the browser.
    'Cache-Control': 'no-cache, no-transform',
    // nginx-style proxies buffer responses by default, which would hold the events back.
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  });

  const send = (event: JobEvent) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  send({ type: 'snapshot', job: toSnapshot(job) });
  if (isTerminalStatus(job.status)) {
    res.end();
    return;
  }

  const unsubscribe = store.subscribe(job.id, (event) => {
    send(event);
    if (event.type === 'completed' || event.type === 'failed' || event.type === 'cancelled') {
      res.end();
    }
  });
  // A comment line: ignored by EventSource, but traffic for the proxies in between.
  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, heartbeatMs);

  res.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe?.();
    req.log.debug({ jobId: job.id }, 'Job event stream closed');
  });
}

/**
 * The job, if it exists and belongs to this user. Someone else's job is "not found" — the same
 * 404 as an unknown id, so ids can't be probed for existence.
 */
function findJob(store: JobStore, id: string | undefined, user: User): Job {
  const job = id !== undefined && JobIdSchema.safeParse(id).success ? store.get(id) : undefined;
  if (job?.ownerId !== user.id) {
    throw jobNotFoundError();
  }
  return job;
}

/** `requireAllowed` ran on every jobs route; this only narrows the type. */
function signedInUser(req: Request): User {
  if (!req.user) {
    throw new Error('A jobs route ran without requireAllowed');
  }
  return req.user;
}

/**
 * multer to disk, straight into the job's temp dir, under a fixed name; one file in `file`.
 * A new instance per request because the destination is per request — it's only a config object.
 * Parse errors are translated here, where we know they came from the upload (see transcribe.ts).
 * On an error multer deletes the partly written file itself; the dir goes in the route's `finally`.
 */
function receiveUpload(
  req: Request,
  res: Response,
  dir: string,
  maxUploadBytes: number,
): Promise<void> {
  const upload: RequestHandler = multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (_req, _file, callback) => {
        callback(null, UPLOAD_FILE_NAME);
      },
    }),
    limits: { fileSize: maxUploadBytes, files: 1 },
  }).single('file');

  return new Promise((resolve, reject) => {
    upload(req, res, (error: unknown) => {
      if (error) {
        reject(toUploadError(error, maxUploadBytes));
      } else {
        resolve();
      }
    });
  });
}

function toUploadError(error: unknown, maxUploadBytes: number): HttpError {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    const maxMb = Math.floor(maxUploadBytes / (1024 * 1024));
    return new HttpError(413, 'FILE_TOO_LARGE', `File is too large. The limit is ${maxMb} MB.`, {
      cause: error,
    });
  }
  return new HttpError(400, 'BAD_REQUEST', 'Malformed upload request.', { cause: error });
}
