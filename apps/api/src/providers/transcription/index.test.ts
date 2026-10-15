import { describe, expect, it } from 'vitest';

import { loadEnv } from '../../config/env';
import { createTranscriptionProvider } from './index';

describe('createTranscriptionProvider', () => {
  it('creates the fake provider', () => {
    const env = loadEnv({ TRANSCRIPTION_PROVIDER: 'fake', LLM_PROVIDER: 'fake' });

    expect(createTranscriptionProvider(env).model).toBe('fake');
  });

  it('creates the OpenAI provider with the configured model', () => {
    const env = loadEnv({
      LLM_PROVIDER: 'fake',
      OPENAI_API_KEY: 'sk-test',
      OPENAI_TRANSCRIBE_MODEL: 'gpt-4o-mini-transcribe',
    });

    expect(createTranscriptionProvider(env).model).toBe('gpt-4o-mini-transcribe');
  });
});
