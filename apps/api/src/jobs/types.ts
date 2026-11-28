import type {
  ApiErrorCode,
  JobProgress,
  JobSnapshot,
  JobStatus,
  RunningJobStage,
  SummaryResponse,
  TranscribeOptions,
  TranscribeResponse,
  UploadExtraction,
  UserId,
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
  /** Optional so the runner can be tested on its own; always set by `POST /api/jobs`. */
  owner?: JobOwner;
  /** What the browser says it did with the file (statistics only — it can't be checked). */
  extraction?: UploadExtraction;
  /**
   * The owner's daily minutes; the pipeline reserves the recording's length before transcribing.
   * Always set by `POST /api/jobs`; optional so the runner can be tested on its own.
   */
  budget?: JobBudget;
  requestId?: string;
}

/** Who created the job: the id owns it, the email is the key of the quota and the audit log. */
export interface JobOwner {
  id: UserId;
  /** Verified, lowercase. */
  email: string;
}

/** What the pipeline learned about the audio before the first paid call. */
export interface PreparedAudioFacts {
  /** `undefined` without ffmpeg (the length is then estimated for the quota). */
  durationSec: number | undefined;
  /** True if the server extracted the audio (the fallback path). */
  extracted: boolean;
}

/** How a running job reports back; the runner turns the calls into `JobEvent`s. */
export interface JobContext {
  /** Aborted when the job is cancelled. */
  signal: AbortSignal;
  onStage: (stage: RunningJobStage) => void;
  onProgress: (progress: JobProgress) => void;
  /** Once the audio is ready — so a job that fails later still reports its length. */
  onPrepared: (facts: PreparedAudioFacts) => void;
}

/** Minutes a job reserved from its owner's quota, as the runner saw them go. */
export interface JobBilling {
  reservedSec: number;
  /** When the first reservation was made (epoch ms); absent if nothing was reserved. */
  reservedAt?: number;
  /** The reservation was given back: the job ended before the first paid call. */
  released: boolean;
}

/** Everything about a finished job the audit record is built from (`audit/record-job.ts`). */
export interface FinishedJob {
  id: string;
  input: JobInput;
  status: 'completed' | 'failed' | 'cancelled';
  /** `failed` — the job's error; `cancelled` — `JOB_CANCELLED`. */
  errorCode?: ApiErrorCode;
  /** Only when completed. */
  output?: JobOutput;
  /** Absent when the job ended before its audio was ready. */
  prepared?: PreparedAudioFacts;
  billing: JobBilling;
  /** From the start of the processing; 0 for a job that never left the queue. */
  processingMs: number;
  /** Epoch ms. */
  finishedAt: number;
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
