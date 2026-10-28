import type { Logger } from 'pino';

import { toErrorResponse } from '../lib/error-response';
import { HttpError } from '../lib/http-error';
import { removeTempDir } from '../media/temp-files';
import type { JobStore } from './job-store';
import type { JobInput, JobOutput, JobPipeline } from './types';

export interface JobRunnerOptions {
  store: JobStore;
  pipeline: JobPipeline;
  /** Jobs processed at the same time (`MAX_CONCURRENT_JOBS`). */
  maxConcurrentJobs: number;
  /** Jobs allowed to wait for a free slot (`MAX_QUEUED_JOBS`); 0 = no waiting at all. */
  maxQueuedJobs: number;
  logger: Logger;
}

export interface JobRunner {
  /**
   * Creates a job and starts it, or queues it when every slot is busy. Returns the job id.
   * Throws `JOB_QUEUE_FULL` (503) without creating anything; the caller still owns the temp dir.
   */
  submit(input: JobInput): string;
  /**
   * Cancels a waiting or running job and resolves once it has really stopped: ffmpeg killed,
   * provider calls aborted, temp dir removed. Resolves `false` for an unknown id; a job that has
   * already finished stays as it is (`true`, idempotent).
   */
  cancel(id: string): Promise<boolean>;
  /** True when `submit` would throw `JOB_QUEUE_FULL` — lets the route refuse before the upload. */
  isFull(): boolean;
  /** Cancels every waiting and running job (graceful shutdown); resolves when all have stopped. */
  cancelAll(): Promise<void>;
  /** Current load, for tests and diagnostics. */
  stats(): { running: number; queued: number };
}

type Outcome =
  | { status: 'completed'; output: JobOutput }
  | { status: 'failed'; error: unknown }
  | { status: 'cancelled' };

/** A job that hasn't finished yet — waiting in the queue or running. */
interface ActiveJob {
  input: JobInput;
  controller: AbortController;
  submittedAt: number;
  startedAt?: number;
  /** Settles when the job has reached its final state. */
  finished: Promise<void>;
  markFinished: () => void;
}

/**
 * Queue with a concurrency limit and one `AbortController` per job. Every job ends in exactly
 * one of `completed | failed | cancelled`, and its temp dir is removed *before* that final
 * event — so a client that sees the end of the stream can rely on nothing being left behind.
 */
export function createJobRunner({
  store,
  pipeline,
  maxConcurrentJobs,
  maxQueuedJobs,
  logger,
}: JobRunnerOptions): JobRunner {
  const active = new Map<string, ActiveJob>();
  const queue: string[] = [];
  let running = 0;

  const startNext = () => {
    while (running < maxConcurrentJobs && queue.length > 0) {
      const id = queue.shift();
      const job = id === undefined ? undefined : active.get(id);
      if (id !== undefined && job) {
        start(id, job);
      }
    }
  };

  const start = (id: string, job: ActiveJob) => {
    running++;
    job.startedAt = performance.now();
    // On the next microtask: `submit` returns the id (and the caller can subscribe) before the
    // job emits anything.
    void Promise.resolve()
      .then(() => run(id, job))
      .finally(() => {
        running--;
        startNext();
      });
  };

  const run = async (id: string, job: ActiveJob) => {
    const { signal } = job.controller;
    let outcome: Outcome;
    try {
      const output = await pipeline(job.input, {
        signal,
        onStage: (stage) => {
          store.setStage(id, stage);
        },
        onProgress: (progress) => {
          store.setProgress(id, progress);
        },
      });
      outcome = { status: 'completed', output };
    } catch (error) {
      // After a cancel, whatever failed is a consequence of the abort, not a real failure.
      outcome = signal.aborted ? { status: 'cancelled' } : { status: 'failed', error };
    } finally {
      await cleanUp(id, job.input);
    }
    finish(id, job, outcome);
  };

  const cancelQueued = async (id: string, job: ActiveJob) => {
    try {
      await cleanUp(id, job.input);
    } finally {
      finish(id, job, { status: 'cancelled' });
    }
  };

  /** Never throws: a cleanup failure must not replace the job's outcome. */
  const cleanUp = async (id: string, input: JobInput) => {
    try {
      await removeTempDir(input.tempDir);
    } catch (error) {
      logger.error({ err: error, jobId: id }, 'Failed to remove the job temp dir');
    }
  };

  const finish = (id: string, job: ActiveJob, outcome: Outcome) => {
    active.delete(id);
    try {
      record(id, job, outcome);
    } catch (error) {
      // Only a bug gets here (a state change the store rejects); don't leave the job hanging.
      logger.error({ err: error, jobId: id }, 'Failed to record the job outcome');
    } finally {
      job.markFinished();
    }
  };

  /** Stores the final state and writes the one log line per job. */
  const record = (id: string, job: ActiveJob, outcome: Outcome) => {
    const { options, file, requestId } = job.input;
    const nowMs = performance.now();
    // Never the transcript, the output or the file name — they may contain personal data.
    const fields = {
      jobId: id,
      ...(requestId !== undefined && { requestId }),
      job: {
        status: outcome.status,
        mode: options.mode,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        ...(job.input.ownerId !== undefined && { ownerId: job.input.ownerId }),
        sizeBytes: file.sizeBytes,
        mimeType: file.mimeType,
        queuedMs: Math.round((job.startedAt ?? nowMs) - job.submittedAt),
        ...(job.startedAt !== undefined && { processingMs: Math.round(nowMs - job.startedAt) }),
        ...(outcome.status === 'completed' && statsFields(outcome.output)),
      },
    };

    switch (outcome.status) {
      case 'completed': {
        store.complete(id, outcome.output.response);
        logger.info(fields, 'Job completed');
        break;
      }
      case 'cancelled': {
        store.cancel(id);
        logger.info(fields, 'Job cancelled');
        break;
      }
      case 'failed': {
        const { status, code, message, details } = toErrorResponse(outcome.error);
        store.fail(id, { code, message, ...(details && { details }) });
        const failed = { ...fields, job: { ...fields.job, errorCode: code } };
        // An `HttpError` is an expected outcome (e.g. too long); anything else gets the stack.
        if (outcome.error instanceof HttpError) {
          logger.info(failed, 'Job failed');
        } else {
          logger[status >= 500 ? 'error' : 'warn']({ ...failed, err: outcome.error }, 'Job failed');
        }
        break;
      }
    }
  };

  const isFull = () => running >= maxConcurrentJobs && queue.length >= maxQueuedJobs;

  const cancel = async (id: string) => {
    const job = active.get(id);
    if (!job) {
      return store.get(id) !== undefined;
    }

    const queuedAt = queue.indexOf(id);
    if (queuedAt === -1) {
      // Running: the pipeline sees the abort, `run` cleans up and records `cancelled`.
      job.controller.abort();
    } else {
      queue.splice(queuedAt, 1);
      void cancelQueued(id, job);
    }
    await job.finished;
    return true;
  };

  return {
    submit(input) {
      if (isFull()) {
        throw queueFullError();
      }

      const { id } = store.create({
        ...(input.ownerId !== undefined && { ownerId: input.ownerId }),
        ...(input.requestId !== undefined && { requestId: input.requestId }),
      });
      // Assigned synchronously by the executor below.
      let markFinished!: () => void;
      const finished = new Promise<void>((resolve) => {
        markFinished = resolve;
      });
      active.set(id, {
        input,
        controller: new AbortController(),
        submittedAt: performance.now(),
        finished,
        markFinished,
      });
      queue.push(id);
      startNext();
      return id;
    },

    cancel,

    isFull,

    async cancelAll() {
      // Waiting jobs first, so none of them takes a slot freed by a cancelled running job.
      const ids = [...queue, ...active.keys()];
      await Promise.all(ids.map(cancel));
    },

    stats() {
      return { running, queued: queue.length };
    },
  };
}

export function queueFullError(): HttpError {
  return new HttpError(
    503,
    'JOB_QUEUE_FULL',
    'The server is busy processing other files. Please try again in a few minutes.',
  );
}

function statsFields({ response, stats }: JobOutput) {
  return {
    ...stats,
    models: response.models,
    ...(response.mode !== 'transcript' && { usage: response.usage }),
  };
}
