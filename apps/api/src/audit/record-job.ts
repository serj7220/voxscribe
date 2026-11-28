import { AUDIT_FORMAT_VERSION, type ExtractionPath, type JobAuditRecord } from '@voxscribe/shared';

import type { FinishedJob } from '../jobs/types';
import type { CostEstimator } from '../pricing/pricing';

export interface JobRecordDeps {
  /** The configured providers' models — what a job that ended without a result was using. */
  models: { transcription: string; llm: string };
  costs: CostEstimator;
}

/** Thousandths of a minute (0.06 s): exact enough to restore the quota, short in the file. */
const roundMin = (sec: number) => Math.round((sec / 60) * 1000) / 1000;

/**
 * The one place a finished job becomes its audit record. Only what the shared schema allows
 * (no file name, no text of any kind); a job without an owner (runner tests) has no record.
 */
export function buildJobRecord(job: FinishedJob, deps: JobRecordDeps): JobAuditRecord | undefined {
  const { input, billing, output, prepared } = job;
  if (!input.owner) {
    return undefined;
  }
  const { options, file } = input;
  const usesLlm = options.mode !== 'transcript';

  // Kept minutes: reserved and not given back. A cancel after the first paid call keeps them.
  const billedMin = billing.released ? 0 : roundMin(billing.reservedSec);
  const response = output?.response;
  const models: JobAuditRecord['models'] = response?.models ?? {
    transcription: deps.models.transcription,
    ...(usesLlm && { llm: deps.models.llm }),
  };
  // Only a completed job knows its tokens: a translation that fails in chunk 3 has paid for
  // chunks 1–2, which the estimate misses (the Usage pages have them).
  const tokens =
    response && response.mode !== 'transcript'
      ? { in: response.usage.llmInputTokens, out: response.usage.llmOutputTokens }
      : undefined;
  const llmCalls = output?.stats.llmCalls ?? 0;
  const extraction: ExtractionPath = prepared?.extracted ? 'server' : (input.extraction ?? 'none');

  return {
    v: AUDIT_FORMAT_VERSION,
    ts: new Date(job.finishedAt).toISOString(),
    type: 'job',
    requestId: input.requestId ?? 'unknown',
    jobId: job.id,
    userId: input.owner.id,
    email: input.owner.email,
    mode: options.mode,
    sourceLang: options.sourceLang,
    ...(options.targetLang !== undefined && { targetLang: options.targetLang }),
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    durationSec: prepared?.durationSec ?? null,
    billedMin,
    ...(billedMin > 0 &&
      billing.reservedAt !== undefined && {
        billedAt: new Date(billing.reservedAt).toISOString(),
      }),
    extraction,
    models,
    ...(output?.stats.promptVersion !== undefined && {
      promptVersion: output.stats.promptVersion,
    }),
    ...(tokens && { tokens }),
    ...(llmCalls > 0 && { chunks: llmCalls }),
    costUsd: deps.costs.job({
      transcriptionModel: models.transcription,
      audioMin: billedMin,
      ...(tokens && models.llm !== undefined && { llm: { model: models.llm, tokens } }),
    }),
    processingMs: job.processingMs,
    status: job.status,
    ...(job.errorCode !== undefined && { errorCode: job.errorCode }),
    refunded: billedMin === 0,
  };
}
