import type { Logger } from 'pino';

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
  ...pipelineDeps
}: JobsOptions): Jobs {
  const store = createJobStore({ ttlMs, validate });
  const runner = createJobRunner({
    store,
    pipeline: createJobPipeline(pipelineDeps),
    maxConcurrentJobs,
    maxQueuedJobs,
    logger,
  });
  const summarizer = createJobSummarizer({
    store,
    llmProvider: pipelineDeps.llmProvider,
    maxOutputTokens: pipelineDeps.llm.maxOutputTokens,
  });
  return { store, runner, summarizer };
}
