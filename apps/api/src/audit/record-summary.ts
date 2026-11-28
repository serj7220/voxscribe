import {
  type ApiErrorCode,
  AUDIT_FORMAT_VERSION,
  type AuditStatus,
  type SourceLanguage,
  type SummaryAuditRecord,
} from '@voxscribe/shared';

import type { JobOwner } from '../jobs/types';
import type { CostEstimator, TokenCounts } from '../pricing/pricing';

/** Who asked for a summary: the job's owner, and the request that started the LLM call. */
export interface SummaryRequester extends JobOwner {
  requestId?: string;
}

/** One LLM call of `POST /api/jobs/:id/summary`, as `JobSummarizer` reports it. */
export interface SummaryCall {
  jobId: string;
  requester: SummaryRequester;
  lang: SourceLanguage;
  model: string;
  promptVersion: string;
  /** Absent when the call didn't complete. */
  tokens?: TokenCounts;
  processingMs: number;
  status: AuditStatus;
  errorCode?: ApiErrorCode;
  /** Epoch ms. */
  finishedAt: number;
}

export function buildSummaryRecord(call: SummaryCall, costs: CostEstimator): SummaryAuditRecord {
  return {
    v: AUDIT_FORMAT_VERSION,
    ts: new Date(call.finishedAt).toISOString(),
    type: 'summary',
    requestId: call.requester.requestId ?? 'unknown',
    jobId: call.jobId,
    userId: call.requester.id,
    email: call.requester.email,
    lang: call.lang,
    model: call.model,
    promptVersion: call.promptVersion,
    ...(call.tokens && { tokens: call.tokens }),
    // A failed call may still have cost something; without its tokens it can't be estimated.
    costUsd: call.tokens ? costs.summary({ model: call.model, tokens: call.tokens }) : 0,
    processingMs: call.processingMs,
    status: call.status,
    ...(call.errorCode !== undefined && { errorCode: call.errorCode }),
  };
}
