import { pino } from 'pino';
import { vi } from 'vitest';

import { createJobs, type Jobs, type JobsOptions } from '../jobs';
import { createFakeLlmProvider } from '../providers/llm/fake';
import type { TranscriptionProvider } from '../providers/transcription';
import { createFakeTranscriptionProvider } from '../providers/transcription/fake';

/** The fake provider's `transcribe` behind a spy: to assert whether (and when) it was called. */
export function createTranscribeSpy() {
  const fake = createFakeTranscriptionProvider();
  return vi.fn((...args: Parameters<TranscriptionProvider['transcribe']>) =>
    fake.transcribe(...args),
  );
}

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
