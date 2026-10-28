import { describe, expect, it } from 'vitest';

import { loadEnv } from '../../config/env';
import { TEST_SESSION_SECRET } from '../../test/create-test-auth';
import { createTranscriptionProvider } from './index';

describe('createTranscriptionProvider', () => {
  it('creates the fake provider', () => {
    const env = loadEnv({
      SESSION_SECRET: TEST_SESSION_SECRET,
      TRANSCRIPTION_PROVIDER: 'fake',
      LLM_PROVIDER: 'fake',
    });

    expect(createTranscriptionProvider(env).model).toBe('fake');
  });

  it('creates the OpenAI provider with the configured model', () => {
    const env = loadEnv({
      SESSION_SECRET: TEST_SESSION_SECRET,
      LLM_PROVIDER: 'fake',
      OPENAI_API_KEY: 'sk-test',
      OPENAI_TRANSCRIBE_MODEL: 'gpt-4o-mini-transcribe',
    });

    expect(createTranscriptionProvider(env).model).toBe('gpt-4o-mini-transcribe');
  });
});
