import { z } from 'zod';

import { LanguageCodeSchema, SourceLanguageSchema } from '../languages';
import { UserIdSchema } from './auth';
import { ApiErrorCodeSchema } from './error';
import { ExtractionPathSchema, JobIdSchema } from './job';
import { OutputModeSchema } from './mode';
import { ModelIdSchema } from './transcribe';

/**
 * The audit log: one JSON line per record in `audit-YYYY-MM.jsonl`, append-only.
 *
 * Every record is a **strict** object — an unknown key fails validation, and the server validates
 * each record before writing it. That is what keeps the privacy rule in code rather than in a
 * comment: a file name, a transcript or an IP address can't be written even by mistake, because
 * no record has a field for it.
 *
 * Never in a record: file names (not even hashed), transcripts, translations, summaries, prompts,
 * IP addresses, cookies, tokens of any kind.
 */

/** The format version, so a future change can still read old lines. */
export const AUDIT_FORMAT_VERSION = 1;

const recordBase = {
  v: z.literal(AUDIT_FORMAT_VERSION),
  /** When the record was written (UTC). */
  ts: z.iso.datetime(),
};

/** Verified, lowercase — the key of the quota and of the allowlist. */
export const LowercaseEmailSchema = z.email().lowercase();

/** The `X-Request-Id` of the request that created the job or made the call. */
const RequestIdSchema = z.string().min(1).max(200);

const count = z.number().int().nonnegative();

/** Tokens of the LLM calls, summed. */
export const AuditTokensSchema = z.strictObject({ in: count, out: count });

/** Estimated, from the price table; `null` when a model has no price there. */
const CostUsdSchema = z.number().nonnegative().nullable();

const FINISHED_STATUSES = ['completed', 'failed', 'cancelled'] as const;

export const AuditStatusSchema = z.enum(FINISHED_STATUSES);

export type AuditStatus = z.infer<typeof AuditStatusSchema>;

/** Statuses: `completed` has no error code, `failed` always has one. */
function checkErrorCode(
  record: { status: AuditStatus; errorCode?: unknown },
  ctx: z.RefinementCtx,
): void {
  if (record.status === 'completed' && record.errorCode !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['errorCode'],
      message: 'A completed record has no error code.',
    });
  }
  if (record.status === 'failed' && record.errorCode === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['errorCode'],
      message: 'A failed record has an error code.',
    });
  }
}

/** One finished job — completed, failed or cancelled — written once, when it ends. */
export const JobAuditRecordSchema = z
  .strictObject({
    ...recordBase,
    type: z.literal('job'),
    requestId: RequestIdSchema,
    jobId: JobIdSchema,
    userId: UserIdSchema,
    email: LowercaseEmailSchema,
    mode: OutputModeSchema,
    sourceLang: SourceLanguageSchema,
    /** Only for a translation or a summary. */
    targetLang: LanguageCodeSchema.optional(),
    /** Of the upload, as the browser declared it. */
    mimeType: z.string().min(1).max(255),
    sizeBytes: count,
    /** `null` when the job ended before its length was known (e.g. ffprobe failed). */
    durationSec: z.number().nonnegative().nullable(),
    /** Charged to the quota; 0 when nothing was reserved or the reservation was given back. */
    billedMin: z.number().nonnegative(),
    /**
     * When the minutes were reserved — present exactly when `billedMin > 0`. Usage is restored on
     * start by the UTC day of this time, as the quota charged it, not by `ts`.
     */
    billedAt: z.iso.datetime().optional(),
    extraction: ExtractionPathSchema,
    models: z.strictObject({
      transcription: ModelIdSchema,
      /** Only for a translation or a summary. */
      llm: ModelIdSchema.optional(),
    }),
    promptVersion: z.string().min(1).max(100).optional(),
    tokens: AuditTokensSchema.optional(),
    /** LLM calls (translation chunks); absent when no LLM call was made. */
    chunks: z.number().int().positive().optional(),
    costUsd: CostUsdSchema,
    processingMs: count,
    status: AuditStatusSchema,
    errorCode: ApiErrorCodeSchema.optional(),
    /**
     * No minutes kept: none were reserved (the job ended before its length was checked against
     * the quota), or they were given back (it ended before the first transcription call).
     */
    refunded: z.boolean(),
  })
  .superRefine((record, ctx) => {
    const issue = (path: string, message: string) => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };

    checkErrorCode(record, ctx);
    const usesLlm = record.mode !== 'transcript';
    if (usesLlm !== (record.targetLang !== undefined)) {
      issue(
        'targetLang',
        'A translation or a summary has a target language, a transcript has none.',
      );
    }
    if (!usesLlm && record.models.llm !== undefined) {
      issue('models', 'A transcript uses no LLM.');
    }
    if (record.billedMin > 0 !== (record.billedAt !== undefined)) {
      issue('billedAt', 'A record has `billedAt` exactly when minutes were charged.');
    }
    if (record.refunded && record.billedMin > 0) {
      issue('billedMin', 'A refunded job is charged nothing.');
    }
  });

export type JobAuditRecord = z.infer<typeof JobAuditRecordSchema>;

/**
 * One call of `POST /api/jobs/:id/summary` that reached the LLM. A summary answered from the one
 * already kept with the job costs nothing and isn't recorded. Quota minutes don't change.
 */
export const SummaryAuditRecordSchema = z
  .strictObject({
    ...recordBase,
    type: z.literal('summary'),
    requestId: RequestIdSchema,
    jobId: JobIdSchema,
    userId: UserIdSchema,
    email: LowercaseEmailSchema,
    /** The summary's language (`auto` — the recording's own). */
    lang: SourceLanguageSchema,
    model: ModelIdSchema,
    promptVersion: z.string().min(1).max(100),
    /** Absent when the call failed before the provider reported usage. */
    tokens: AuditTokensSchema.optional(),
    costUsd: CostUsdSchema,
    processingMs: count,
    /** `cancelled` — every client waiting for it went away and the call was aborted. */
    status: AuditStatusSchema,
    errorCode: ApiErrorCodeSchema.optional(),
  })
  .superRefine((record, ctx) => {
    checkErrorCode(record, ctx);
    if (record.status === 'completed' && record.tokens === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['tokens'],
        message: 'A completed call has its tokens.',
      });
    }
  });

export type SummaryAuditRecord = z.infer<typeof SummaryAuditRecordSchema>;

export const ACCESS_ACTIONS = ['allow', 'revoke'] as const;

/** An admin added an email to the allowlist on the admin page, or removed it. */
export const AccessAuditRecordSchema = z.strictObject({
  ...recordBase,
  type: z.literal('access'),
  action: z.enum(ACCESS_ACTIONS),
  /** The email that was allowed or revoked. */
  email: LowercaseEmailSchema,
  /** The admin who did it. */
  byUserId: UserIdSchema,
});

export type AccessAuditRecord = z.infer<typeof AccessAuditRecordSchema>;

/** One line of the audit log. */
export const AuditRecordSchema = z.discriminatedUnion('type', [
  JobAuditRecordSchema,
  SummaryAuditRecordSchema,
  AccessAuditRecordSchema,
]);

export type AuditRecord = z.infer<typeof AuditRecordSchema>;
