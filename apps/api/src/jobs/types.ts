import type {
  JobProgress,
  JobSnapshot,
  JobStatus,
  RunningJobStage,
  SummaryResponse,
  TranscribeOptions,
  TranscribeResponse,
} from '@voxscribe/shared';

import type { JobBudget } from '../budget/quota';
import type { UploadedFile } from '../services/prepare-audio';

/** A job as the server keeps it: the public snapshot plus fields the client never sees. */
export interface Job extends JobSnapshot {
  /** The user who created it — the only one who may read, stream, cancel or summarize it. */
  ownerId?: string;
  /** The request that created the job: logged with the job and echoed in its `error`. */
  requestId?: string;
  /**
   * Made on request after the job completed (`POST /api/jobs/:id/summary`) and kept until the
   * TTL, so asking again costs nothing. Not part of the snapshot.
   */
  summary?: SummaryResponse;
}

/** What `POST /api/jobs` hands over to the runner. */
export interface JobInput {
  /**
   * The job's own temp dir with the upload inside. From a successful `submit` on, the runner owns
   * it and removes it when the job ends — completed, failed or cancelled.
   */
  tempDir: string;
  file: UploadedFile;
  options: TranscribeOptions;
  ownerId?: string;
  /**
   * The owner's daily minutes; the pipeline reserves the recording's length before transcribing.
   * Always set by `POST /api/jobs`; optional so the runner can be tested on its own.
   */
  budget?: JobBudget;
  requestId?: string;
}

/** How a running job reports back; the runner turns the calls into `JobEvent`s. */
export interface JobContext {
  /** Aborted when the job is cancelled. */
  signal: AbortSignal;
  onStage: (stage: RunningJobStage) => void;
  onProgress: (progress: JobProgress) => void;
}

/** Log-only details of a finished job — never part of the API response. */
export interface JobStats {
  promptVersion?: string;
  /** More than 1 when a long recording was split into segments. */
  transcriptionCalls: number;
  llmCalls: number;
  /** True if the server extracted the audio (the fallback path). */
  extracted: boolean;
  durationSec: number | undefined;
}

export interface JobOutput {
  response: TranscribeResponse;
  stats: JobStats;
}

/** The work of one job, from the upload on disk to the result. */
export type JobPipeline = (input: JobInput, context: JobContext) => Promise<JobOutput>;

export function isTerminalStatus(status: JobStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}
