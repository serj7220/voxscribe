import type { Env } from '../../config/env';
import { createFakeTranscriptionProvider } from './fake';
import { createOpenAiTranscriptionProvider } from './openai';
import type { TranscriptionProvider } from './types';

export type * from './types';

/** Picks the provider configured by `TRANSCRIPTION_PROVIDER`. */
export function createTranscriptionProvider(env: Env): TranscriptionProvider {
  switch (env.TRANSCRIPTION_PROVIDER) {
    case 'openai':
      return createOpenAiTranscriptionProvider({
        apiKey: env.OPENAI_API_KEY,
        model: env.OPENAI_TRANSCRIBE_MODEL,
        timeoutMs: env.TRANSCRIBE_TIMEOUT_MS,
      });
    case 'fake':
      return createFakeTranscriptionProvider({ delayMs: env.FAKE_DELAY_MS });
  }
}
