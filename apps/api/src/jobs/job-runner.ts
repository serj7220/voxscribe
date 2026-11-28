import type { ApiErrorCode } from '@voxscribe/shared';
import type { Logger } from 'pino';

import type { JobBudget } from '../budget/quota';
import { toErrorResponse } from '../lib/error-response';
import { HttpError } from '../lib/http-error';
import { removeTempDir } from '../media/temp-files';
import type { JobStore } from './job-store';
import type {
  FinishedJob,
  JobBilling,
  JobInput,
  JobOutput,
  JobPipeline,
  PreparedAudioFacts,
} from './types';

export interface JobRunnerOptions {
  store: JobStore;
  pipeline: JobPipeline;
  /** Jobs processed at the same time (`MAX_CONCURRENT_JOBS`). */
  maxConcurrentJobs: number;
  /** Jobs allowed to wait for a free slot (`MAX_QUEUED_JOBS`); 0 = no waiting at all. */
  maxQueuedJobs: number;
  logger: Logger;
  /**
   * Called once per job, after its final state is stored — completed, failed or cancelled,
   * including a job stopped while waiting. The audit log hangs here. Must not throw.
   */
  onFinished?: (job: FinishedJob) => void;
  /** Wall clock for `FinishedJob` times; tests pin it. */
  now?: () => number;
}

export interface JobRunner {
  /**
   * Creates a job and starts it, or queues it when every slot is busy. Returns the job id.
   * Throws `SERVER_RESTARTING` or `JOB_QUEUE_FULL` (503, see `assertAccepting`) without
   * creating anything; the caller still owns the temp dir.
   */
  submit(input: JobInput): string;
  /**
   * Cancels a waiting or running job and resolves once it has really stopped: ffmpeg killed,
   * provider calls aborted, temp dir removed. Resolves `false` for an unknown id; a job that has
   * already finished stays as it is (`true`, idempotent).
   */
  cancel(id: string): Promise<boolean>;
  /**
   * Throws what `submit` would throw right now — lets the route refuse before the upload:
   * `SERVER_RESTARTING` once `drain` has started, `JOB_QUEUE_FULL` when every slot and the
   * queue are taken.
   */
  assertAccepting(): void;
  /**
   * Graceful shutdown (SIGTERM on a redeploy). Refuses new jobs from now on, fails the waiting
   * ones at once (they would hardly get a slot in time), lets the running ones finish for up to
   * `graceMs`, then stops the rest. A job stopped by the drain *fails* with `SERVER_RESTARTING`:
   * the user didn't cancel it. Resolves when every job has stopped and cleaned up.
   */
  drain(graceMs: number): Promise<void>;
  /** Cancels every waiting and running job (test cleanup); resolves when all have stopped. */
  cancelAll(): Promise<void>;
  /** Current load, for tests and diagnostics. */
  stats(): { running: number; queued: number };
}

type Outcome =
  | { status: 'completed'; output: JobOutput }
  | { status: 'failed'; error: unknown }
  | { status: 'cancelled' };

/** Why a job was stopped before it finished on its own. */
type StopReason = 'cancelled' | 'restarting';

/** A job that hasn't finished yet — waiting in the queue or running. */
interface ActiveJob {
  input: JobInput;
  controller: AbortController;
  /** Set before the abort; the first reason wins (a user's cancel during the drain stays one). */
  stopReason?: StopReason;
  submittedAt: number;
  startedAt?: number;
  /** What the job's budget saw — the runner wraps it, so even a failed job reports its minutes. */
  billing: JobBilling;
  prepared?: PreparedAudioFacts;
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
  onFinished,
  now = Date.now,
}: JobRunnerOptions): JobRunner {
  const active = new Map<string, ActiveJob>();
  const queue: string[] = [];
  let running = 0;
  let draining = false;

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
      const input = job.input.budget
        ? { ...job.input, budget: trackBudget(job.input.budget, job.billing, now) }
        : job.input;
      const output = await pipeline(input, {
        signal,
        onPrepared: (facts) => {
          job.prepared = facts;
        },
        onStage: (stage) => {
          store.setStage(id, stage);
        },
        onProgress: (progress) => {
          store.setProgress(id, progress);
        },
      });
      outcome = { status: 'completed', output };
    } catch (error) {
      // After a stop, whatever failed is a consequence of the abort, not a real failure.
      outcome = signal.aborted ? stoppedOutcome(job) : { status: 'failed', error };
    } finally {
      await cleanUp(id, job.input);
    }
    finish(id, job, outcome);
  };

  const stopQueued = async (id: string, job: ActiveJob) => {
    try {
      await cleanUp(id, job.input);
    } finally {
      finish(id, job, stoppedOutcome(job));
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
    const processingMs =
      job.startedAt === undefined ? 0 : Math.round(performance.now() - job.startedAt);
    try {
      const errorCode = record(id, job, outcome);
      onFinished?.({
        id,
        input: job.input,
        status: outcome.status,
        ...(errorCode !== undefined && { errorCode }),
        ...(outcome.status === 'completed' && { output: outcome.output }),
        ...(job.prepared && { prepared: job.prepared }),
        billing: { ...job.billing },
        processingMs,
        finishedAt: now(),
      });
    } catch (error) {
      // Only a bug gets here (a state change the store rejects); don't leave the job hanging.
      logger.error({ err: error, jobId: id }, 'Failed to record the job outcome');
    } finally {
      job.markFinished();
    }
  };

  /** Stores the final state and writes the one log line per job; returns the error code. */
  const record = (id: string, job: ActiveJob, outcome: Outcome): ApiErrorCode | undefined => {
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
        ...(job.input.owner && { ownerId: job.input.owner.id }),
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
        return undefined;
      }
      case 'cancelled': {
        store.cancel(id);
        logger.info(fields, 'Job cancelled');
        return 'JOB_CANCELLED';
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
        return code;
      }
    }
  };

  const assertAccepting = () => {
    if (draining) {
      throw serverRestartingError();
    }
    if (running >= maxConcurrentJobs && queue.length >= maxQueuedJobs) {
      throw queueFullError();
    }
  };

  /** Stops a waiting or running job; resolves once it has finished. */
  const stop = async (id: string, job: ActiveJob, reason: StopReason) => {
    job.stopReason ??= reason;
    const queuedAt = queue.indexOf(id);
    if (queuedAt === -1) {
      // Running: the pipeline sees the abort, `run` cleans up and records the outcome.
      job.controller.abort();
    } else {
      queue.splice(queuedAt, 1);
      void stopQueued(id, job);
    }
    await job.finished;
  };

  const cancel = async (id: string) => {
    const job = active.get(id);
    if (!job) {
      return store.get(id) !== undefined;
    }
    await stop(id, job, 'cancelled');
    return true;
  };

  const stopEach = async (ids: readonly string[], reason: StopReason) => {
    const jobs = ids.flatMap((id) => {
      const job = active.get(id);
      return job ? [{ id, job }] : [];
    });
    await Promise.all(jobs.map(({ id, job }) => stop(id, job, reason)));
  };

  /** Waiting jobs first, so none of them takes a slot freed by a stopped running one. */
  const stopAll = (reason: StopReason) => stopEach([...queue, ...active.keys()], reason);

  const drain = async (graceMs: number) => {
    draining = true;
    // Nothing new starts: `submit` refuses, and the waiting jobs leave the queue right here.
    const waiting = stopEach([...queue], 'restarting');
    const runningJobs = [...active.values()].map(({ finished }) => finished);

    let timer: NodeJS.Timeout | undefined;
    const graceOver = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, graceMs);
    });
    try {
      await Promise.race([Promise.all(runningJobs), graceOver]);
    } finally {
      clearTimeout(timer);
    }
    await Promise.all([waiting, stopAll('restarting')]);
  };

  return {
    submit(input) {
      assertAccepting();

      const { id } = store.create({
        ...(input.owner && { ownerId: input.owner.id }),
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
        billing: { reservedSec: 0, released: false },
        finished,
        markFinished,
      });
      queue.push(id);
      startNext();
      return id;
    },

    cancel,

    assertAccepting,

    drain,

    cancelAll: () => stopAll('cancelled'),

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

export function serverRestartingError(): HttpError {
  return new HttpError(
    503,
    'SERVER_RESTARTING',
    'The server is restarting for an update. Please try again in a minute.',
  );
}

/**
 * The job's budget, with every reservation and release noted in `billing`. The pipeline keeps
 * its own rules (reserve before the first paid call, release only before it); this only watches.
 */
function trackBudget(budget: JobBudget, billing: JobBilling, now: () => number): JobBudget {
  return {
    reserve(durationSec) {
      const reservation = budget.reserve(durationSec);
      billing.reservedSec += durationSec;
      billing.reservedAt ??= now();
      return {
        release() {
          reservation.release();
          billing.released = true;
        },
      };
    },
  };
}

function stoppedOutcome({ stopReason }: ActiveJob): Outcome {
  return stopReason === 'restarting'
    ? { status: 'failed', error: serverRestartingError() }
    : { status: 'cancelled' };
}

function statsFields({ response, stats }: JobOutput) {
  return {
    ...stats,
    models: response.models,
    ...(response.mode !== 'transcript' && { usage: response.usage }),
  };
}
