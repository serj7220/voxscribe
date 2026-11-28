import type { Logger } from 'pino';

import type { AuditLog } from '../audit/audit-log';
import { buildJobRecord } from '../audit/record-job';
import { buildSummaryRecord } from '../audit/record-summary';
import { type CostEstimator, createCostEstimator } from '../pricing/pricing';
import { createJobPipeline, type JobPipelineDeps } from './job-pipeline';
import { createJobRunner, type JobRunner } from './job-runner';
import { createJobStore, type JobStore } from './job-store';
import { createJobSummarizer, type JobSummarizer } from './job-summarizer';

export interface JobsOptions extends JobPipelineDeps {
  maxConcurrentJobs: number;
  maxQueuedJobs: number;
  ttlMs: number;
  /** Validate every job state and event against the shared schemas (dev and tests). */
  validate: boolean;
  logger: Logger;
  /** Where finished jobs and summary calls are recorded; without it nothing is (some tests). */
  audit?: AuditLog;
  /** The cost estimate in the records; the built-in price table by default. */
  costs?: CostEstimator;
  /** Wall clock of the records; tests pin it. */
  now?: () => number;
}

export interface Jobs {
  store: JobStore;
  runner: JobRunner;
  summarizer: JobSummarizer;
}

/** Wires the store, the real pipeline and the runner together — for `server.ts` and API tests. */
export function createJobs({
  maxConcurrentJobs,
  maxQueuedJobs,
  ttlMs,
  validate,
  logger,
  audit,
  costs = createCostEstimator({ logger }),
  now = Date.now,
  ...pipelineDeps
}: JobsOptions): Jobs {
  const models = {
    transcription: pipelineDeps.transcriptionProvider.model,
    llm: pipelineDeps.llmProvider.model,
  };
  const store = createJobStore({ ttlMs, validate });
  const runner = createJobRunner({
    store,
    pipeline: createJobPipeline(pipelineDeps),
    maxConcurrentJobs,
    maxQueuedJobs,
    logger,
    now,
    ...(audit && {
      onFinished: (job) => {
        const record = buildJobRecord(job, { models, costs });
        if (record) {
          audit.write(record);
        }
      },
    }),
  });
  const summarizer = createJobSummarizer({
    store,
    llmProvider: pipelineDeps.llmProvider,
    maxOutputTokens: pipelineDeps.llm.maxOutputTokens,
    now,
    ...(audit && {
      onCall: (call) => {
        audit.write(buildSummaryRecord(call, costs));
      },
    }),
  });
  return { store, runner, summarizer };
}
