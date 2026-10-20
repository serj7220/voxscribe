import { pino } from 'pino';

import { createJobs, type Jobs, type JobsOptions } from '../jobs';
import { createFakeLlmProvider } from '../providers/llm/fake';
import { createFakeTranscriptionProvider } from '../providers/transcription/fake';

/** Jobs with fake providers and no ffmpeg (small audio goes as is); any part can be replaced. */
export function createTestJobs(options: Partial<JobsOptions> = {}): Jobs {
  return createJobs({
    mediaTools: undefined,
    maxSegmentSec: 600,
    transcriptionProvider: createFakeTranscriptionProvider(),
    llmProvider: createFakeLlmProvider(),
    llm: { maxOutputTokens: 1000, chunkChars: 12_000, concurrency: 3 },
    maxConcurrentJobs: 2,
    maxQueuedJobs: 10,
    ttlMs: 60_000,
    validate: true,
    logger: pino({ level: 'silent' }),
    ...options,
  });
}
