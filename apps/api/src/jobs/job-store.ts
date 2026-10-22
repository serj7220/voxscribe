import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';

import {
  type ApiErrorBody,
  type JobEvent,
  JobEventSchema,
  type JobProgress,
  type JobSnapshot,
  JobSnapshotSchema,
  type RunningJobStage,
  type SummaryResponse,
  SummaryResponseSchema,
  type TranscribeResponse,
} from '@voxscribe/shared';

import { HttpError } from '../lib/http-error';
import { isTerminalStatus, type Job } from './types';

export type JobListener = (event: JobEvent) => void;

export interface JobStoreOptions {
  /** How long a finished job (and its result) stays readable. */
  ttlMs: number;
  /**
   * Parse every snapshot and event with the shared schemas before it is stored or emitted, so a
   * state change the contract doesn't allow fails loudly. On in dev and tests; production skips
   * the cost (Phase 4 wires it to `NODE_ENV`).
   */
  validate?: boolean;
}

/**
 * In-memory jobs: their state, a per-job event stream and the removal of finished jobs after
 * the TTL. Knows nothing about queues or processing — the runner decides when a job changes,
 * the store checks that the change is allowed, records it and tells the subscribers.
 */
export interface JobStore {
  create(meta?: { ownerId?: string; requestId?: string }): Job;
  get(id: string): Job | undefined;
  /** Live events of one job; `undefined` for an unknown id. Returns the unsubscribe function. */
  subscribe(id: string, listener: JobListener): (() => void) | undefined;
  /** Starts a stage; the first call moves the job from `pending` to `running`. */
  setStage(id: string, stage: RunningJobStage): void;
  setProgress(id: string, progress: JobProgress): void;
  complete(id: string, result: TranscribeResponse): void;
  /** `error` without the request id — the store adds the job's own. */
  fail(id: string, error: Omit<ApiErrorBody, 'requestId'>): void;
  cancel(id: string): void;
  /**
   * Keeps the summary of a completed job — the one change a finished job accepts. Emits no
   * event: the stream ended with the job.
   */
  setSummary(id: string, summary: SummaryResponse): void;
  /** Stops the TTL timers (tests, shutdown). */
  dispose(): void;
}

interface JobRecord {
  /** Replaced on every change, never mutated: a reader's copy stays consistent. */
  job: Job;
  emitter: EventEmitter;
  ttlTimer?: NodeJS.Timeout;
}

/** The job's public part — what `GET /api/jobs/:id` and the `snapshot` event return. */
export function toSnapshot({
  ownerId: _ownerId,
  requestId: _requestId,
  summary: _summary,
  ...snapshot
}: Job): JobSnapshot {
  return snapshot;
}

/** Unknown, removed after its TTL, or not even a valid id — the same 404 for all. */
export function jobNotFoundError(): HttpError {
  return new HttpError(404, 'JOB_NOT_FOUND', 'This job does not exist or has expired.');
}

export function createJobStore({ ttlMs, validate = true }: JobStoreOptions): JobStore {
  const records = new Map<string, JobRecord>();

  const now = () => new Date().toISOString();

  const getRecord = (id: string): JobRecord => {
    const record = records.get(id);
    if (!record) {
      throw new Error(`Unknown job ${id}`);
    }
    return record;
  };

  /** Records the new state and emits the event — both checked against the contract first. */
  const commit = (record: JobRecord, job: Job, event: JobEvent) => {
    if (validate) {
      JobSnapshotSchema.parse(toSnapshot(job));
      JobEventSchema.parse(event);
    }
    record.job = job;
    record.emitter.emit('event', event);
  };

  /** Applies a change to a job that hasn't finished yet; finished jobs are immutable. */
  const update = (id: string, change: (job: Job) => { job: Job; event: JobEvent }) => {
    const record = getRecord(id);
    if (isTerminalStatus(record.job.status)) {
      throw new Error(`Job ${id} is already ${record.job.status}`);
    }
    const { job, event } = change(record.job);
    commit(record, { ...job, updatedAt: now() }, event);

    if (isTerminalStatus(job.status)) {
      // The stream is over: drop the subscribers, keep the result readable until the TTL.
      record.emitter.removeAllListeners();
      record.ttlTimer = setTimeout(() => records.delete(id), ttlMs);
      // A pending removal must not keep the process alive (tests, shutdown).
      record.ttlTimer.unref();
    }
  };

  const errorOf = (job: Job, error: Omit<ApiErrorBody, 'requestId'>): ApiErrorBody => ({
    ...error,
    ...(job.requestId !== undefined && { requestId: job.requestId }),
  });

  return {
    create({ ownerId, requestId } = {}) {
      const createdAt = now();
      const job: Job = {
        id: randomUUID(),
        status: 'pending',
        stage: 'queued',
        createdAt,
        updatedAt: createdAt,
        ...(ownerId !== undefined && { ownerId }),
        ...(requestId !== undefined && { requestId }),
      };
      if (validate) {
        JobSnapshotSchema.parse(toSnapshot(job));
      }
      records.set(job.id, { job, emitter: new EventEmitter() });
      return job;
    },

    get(id) {
      return records.get(id)?.job;
    },

    subscribe(id, listener) {
      const record = records.get(id);
      if (!record) {
        return undefined;
      }
      record.emitter.on('event', listener);
      return () => {
        record.emitter.off('event', listener);
      };
    },

    setStage(id, stage) {
      update(id, (job) => ({
        job: { ...withoutProgress(job), status: 'running', stage },
        event: { type: 'stage', stage },
      }));
    },

    setProgress(id, progress) {
      update(id, (job) => {
        if (job.status !== 'running' || job.stage === 'queued') {
          throw new Error(`Job ${id} reports progress before it started a stage`);
        }
        return {
          job: { ...job, progress },
          event: { type: 'progress', stage: job.stage, ...progress },
        };
      });
    },

    complete(id, result) {
      update(id, (job) => ({
        job: { ...withoutProgress(job), status: 'completed', result },
        event: { type: 'completed', result },
      }));
    },

    fail(id, error) {
      update(id, (job) => {
        const body = errorOf(job, error);
        return {
          job: { ...withoutProgress(job), status: 'failed', error: body },
          event: { type: 'failed', error: body },
        };
      });
    },

    cancel(id) {
      update(id, (job) => ({
        job: {
          ...withoutProgress(job),
          status: 'cancelled',
          error: errorOf(job, { code: 'JOB_CANCELLED', message: 'The job was cancelled.' }),
        },
        event: { type: 'cancelled' },
      }));
    },

    setSummary(id, summary) {
      const record = getRecord(id);
      if (record.job.status !== 'completed') {
        throw new Error(`Job ${id} is ${record.job.status}, only a completed job gets a summary`);
      }
      if (validate) {
        SummaryResponseSchema.parse(summary);
      }
      // `updatedAt` stays: it tracks the job's lifecycle, which ended with the result.
      record.job = { ...record.job, summary };
    },

    dispose() {
      for (const record of records.values()) {
        clearTimeout(record.ttlTimer);
        record.emitter.removeAllListeners();
      }
      records.clear();
    },
  };
}

/** Progress belongs to one stage; a new stage or the end of the job clears it. */
function withoutProgress({ progress: _progress, ...job }: Job): Job {
  return job;
}
