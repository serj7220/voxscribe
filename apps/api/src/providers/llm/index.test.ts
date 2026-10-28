import { describe, expect, it } from 'vitest';

import { loadEnv } from '../../config/env';
import { TEST_SESSION_SECRET } from '../../test/create-test-auth';
import { createLlmProvider } from './index';

describe('createLlmProvider', () => {
  it('creates the fake provider', () => {
    const env = loadEnv({
      SESSION_SECRET: TEST_SESSION_SECRET,
      TRANSCRIPTION_PROVIDER: 'fake',
      LLM_PROVIDER: 'fake',
    });

    expect(createLlmProvider(env).model).toBe('fake');
  });

  it('creates the Anthropic provider with the configured model', () => {
    const env = loadEnv({
      SESSION_SECRET: TEST_SESSION_SECRET,
      TRANSCRIPTION_PROVIDER: 'fake',
      ANTHROPIC_API_KEY: 'sk-ant-test',
      ANTHROPIC_MODEL: 'claude-haiku-4-5',
    });

    expect(createLlmProvider(env).model).toBe('claude-haiku-4-5');
  });
});
