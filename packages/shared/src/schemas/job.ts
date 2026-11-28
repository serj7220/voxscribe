import { z } from 'zod';

import { ApiErrorBodySchema } from './error';
import { TranscribeResponseSchema } from './transcribe';

/**
 * Server-side stages, in the order a job goes through them. Client-side steps (browser
 * extraction, upload) happen before the job exists and are not part of the contract.
 * `extracting` appears only on the server fallback path; `translating` / `summarizing` only
 * in the matching mode.
 */
export const JOB_STAGES = [
  'queued',
  'extracting',
  'transcribing',
  'translating',
  'summarizing',
] as const;

export const JobStageSchema = z.enum(JOB_STAGES);

export type JobStage = z.infer<typeof JobStageSchema>;

/** The stages of a job that is actually being processed. */
export const RunningJobStageSchema = JobStageSchema.exclude(['queued']);

export type RunningJobStage = z.infer<typeof RunningJobStageSchema>;

/**
 * Lifecycle of a job. Separate from the stage: the status says whether the job is still alive,
 * the stage says what it is doing (or what it was doing when it finished).
 */
export const JOB_STATUSES = ['pending', 'running', 'completed', 'failed', 'cancelled'] as const;

export const JobStatusSchema = z.enum(JOB_STATUSES);

export type JobStatus = z.infer<typeof JobStatusSchema>;

export const JobIdSchema = z.uuid();

const progressShape = {
  done: z.number().int().nonnegative(),
  total: z.number().int().positive(),
};

const isDoneWithinTotal = ({ done, total }: { done: number; total: number }) => done <= total;

const doneWithinTotalError = { path: ['done'], message: '`done` cannot exceed `total`.' };

/** Progress inside a stage that works in steps, e.g. translated chunks. */
export const JobProgressSchema = z
  .object(progressShape)
  .refine(isDoneWithinTotal, doneWithinTotalError);

export type JobProgress = z.infer<typeof JobProgressSchema>;

/**
 * Full state of a job: the response of `GET /api/jobs/:id` and the first SSE event.
 *
 * A flat object with optional fields; the rules that tie them to `status` are checked below,
 * so an inconsistent snapshot (e.g. `completed` without a result) fails validation on both sides.
 */
export const JobSnapshotSchema = z
  .object({
    id: JobIdSchema,
    status: JobStatusSchema,
    stage: JobStageSchema,
    /** Only while `running`, and only in a stage that reports steps. */
    progress: JobProgressSchema.optional(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    /** Only when `completed`. */
    result: TranscribeResponseSchema.optional(),
    /** Only when `failed` or `cancelled` (then the code is `JOB_CANCELLED`). */
    error: ApiErrorBodySchema.optional(),
  })
  .superRefine((job, ctx) => {
    const issue = (path: string, message: string) => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };

    // The stage is the last one the job reached: a job cancelled (or failed) while waiting
    // stays `queued`, but a running or completed one has always left the queue.
    if (job.status === 'pending' && job.stage !== 'queued') {
      issue('stage', 'A pending job is in the `queued` stage.');
    }
    if ((job.status === 'running' || job.status === 'completed') && job.stage === 'queued') {
      issue('stage', 'A running or completed job has left the `queued` stage.');
    }
    if (job.progress !== undefined && job.status !== 'running') {
      issue('progress', 'Only a running job has progress.');
    }
    if ((job.status === 'completed') !== (job.result !== undefined)) {
      issue('result', 'A job has a result exactly when it is completed.');
    }
    const hasError = job.status === 'failed' || job.status === 'cancelled';
    if (hasError !== (job.error !== undefined)) {
      issue('error', 'A job has an error exactly when it failed or was cancelled.');
    }
    if (
      job.status === 'cancelled' &&
      job.error !== undefined &&
      job.error.code !== 'JOB_CANCELLED'
    ) {
      issue('error', 'A cancelled job has the error code `JOB_CANCELLED`.');
    }
  });

export type JobSnapshot = z.infer<typeof JobSnapshotSchema>;

/**
 * One message of the `GET /api/jobs/:id/events` SSE stream (sent as JSON in `data:`).
 *
 * The stream starts with a `snapshot`, so a client that reconnects simply replaces its state
 * instead of replaying history. The other events are small deltas; the stream ends after one of
 * the terminal events `completed`, `failed` or `cancelled`.
 */
export const JobEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('snapshot'), job: JobSnapshotSchema }),
  z.object({ type: z.literal('stage'), stage: RunningJobStageSchema }),
  z
    .object({ type: z.literal('progress'), stage: RunningJobStageSchema, ...progressShape })
    .refine(isDoneWithinTotal, doneWithinTotalError),
  z.object({ type: z.literal('completed'), result: TranscribeResponseSchema }),
  z.object({ type: z.literal('failed'), error: ApiErrorBodySchema }),
  z.object({ type: z.literal('cancelled') }),
]);

export type JobEvent = z.infer<typeof JobEventSchema>;

/**
 * Where the audio that was transcribed came from:
 * - `browser` — extracted from a video by ffmpeg.wasm before the upload;
 * - `server` — extracted by the server's ffmpeg (the fallback path);
 * - `none` — the upload was audio and went to the provider as it was (or was only split).
 */
export const EXTRACTION_PATHS = ['browser', 'server', 'none'] as const;

export const ExtractionPathSchema = z.enum(EXTRACTION_PATHS);

export type ExtractionPath = z.infer<typeof ExtractionPathSchema>;

/**
 * Multipart fields of `POST /api/jobs` besides the file and the `TranscribeOptions`. Only the
 * browser knows whether it extracted the audio, so it says so; the server can't verify it and
 * uses it for the audit log's statistics only, never for a decision.
 */
export const JobUploadFieldsSchema = z.object({
  extraction: ExtractionPathSchema.exclude(['server']).default('none'),
});

export type JobUploadFieldsInput = z.input<typeof JobUploadFieldsSchema>;
export type JobUploadFields = z.output<typeof JobUploadFieldsSchema>;

/** What the browser may report: `browser` or `none`. */
export type UploadExtraction = JobUploadFields['extraction'];

/** Response of `POST /api/jobs` (HTTP 202): the job runs in the background. */
export const CreateJobResponseSchema = z.object({ jobId: JobIdSchema });

export type CreateJobResponse = z.infer<typeof CreateJobResponseSchema>;
