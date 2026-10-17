import {
  type CreateJobResponse,
  CreateJobResponseSchema,
  isAcceptedMediaFile,
  type JobEvent,
  JobIdSchema,
  JobSnapshotSchema,
  TranscribeOptionsSchema,
} from '@voxscribe/shared';
import { type Request, type RequestHandler, type Response, Router } from 'express';
import multer from 'multer';

import { type JobRunner, queueFullError } from '../jobs/job-runner';
import { type JobStore, toSnapshot } from '../jobs/job-store';
import { isTerminalStatus, type Job } from '../jobs/types';
import { HttpError } from '../lib/http-error';
import { parseRequest } from '../lib/validation';
import { createTempDir, removeTempDir } from '../media/temp-files';
import { getRequestId } from '../middleware/request-id';

/** Fixed name of the upload in the job's temp dir: the original name never reaches ffmpeg or the log. */
const UPLOAD_FILE_NAME = 'upload';

/** Proxies drop idle connections (Cloudflare after ~100 s); a comment line every 15 s keeps it open. */
const DEFAULT_HEARTBEAT_MS = 15_000;

export interface JobsRouterOptions {
  store: JobStore;
  runner: JobRunner;
  maxUploadBytes: number;
  /** Parent of the per-job temp dirs (`TEMP_DIR`); the OS temp dir by default. */
  tempDir?: string;
  /** Tests shorten it. */
  heartbeatMs?: number;
}

export function createJobsRouter({
  store,
  runner,
  maxUploadBytes,
  tempDir,
  heartbeatMs = DEFAULT_HEARTBEAT_MS,
}: JobsRouterOptions): Router {
  const router = Router();

  router.post('/jobs', async (req, res) => {
    // Before reading the body: a full server answers 503 without first receiving up to 100 MB.
    // `submit` below is still the check that counts.
    if (runner.isFull()) {
      throw queueFullError();
    }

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
    const job = findJob(store, req.params.id);
    res.json(JobSnapshotSchema.parse(toSnapshot(job)));
  });

  router.get('/jobs/:id/events', (req, res) => {
    const job = findJob(store, req.params.id);
    streamEvents(req, res, store, job, heartbeatMs);
  });

  router.delete('/jobs/:id', async (req, res) => {
    // Idempotent: cancelling a finished job changes nothing and is still a success.
    if (!(await runner.cancel(findJob(store, req.params.id).id))) {
      throw jobNotFoundError();
    }
    res.status(204).end();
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

/** Unknown, removed after its TTL, or not even a valid id — the same 404 for all. */
function findJob(store: JobStore, id: string | undefined): Job {
  const job = id !== undefined && JobIdSchema.safeParse(id).success ? store.get(id) : undefined;
  if (!job) {
    throw jobNotFoundError();
  }
  return job;
}

function jobNotFoundError(): HttpError {
  return new HttpError(404, 'JOB_NOT_FOUND', 'This job does not exist or has expired.');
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
