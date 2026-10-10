import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadEnv } from './env';

function mockExit() {
  const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
    throw new Error('process.exit called');
  });
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return { exit, stderr };
}

describe('loadEnv', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies defaults', () => {
    expect(loadEnv({ OPENAI_API_KEY: 'sk-test' })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      LOG_LEVEL: 'info',
      TRANSCRIPTION_PROVIDER: 'openai',
      OPENAI_API_KEY: 'sk-test',
      OPENAI_TRANSCRIBE_MODEL: 'gpt-4o-transcribe',
      TRANSCRIBE_TIMEOUT_MS: 120_000,
    });
  });

  it('coerces numbers from strings', () => {
    const env = loadEnv({
      TRANSCRIPTION_PROVIDER: 'fake',
      PORT: '8080',
      TRANSCRIBE_TIMEOUT_MS: '5000',
    });

    expect(env.PORT).toBe(8080);
    expect(env.TRANSCRIBE_TIMEOUT_MS).toBe(5000);
  });

  it('accepts the fake provider without an API key', () => {
    const env = loadEnv({ TRANSCRIPTION_PROVIDER: 'fake' });

    expect(env.TRANSCRIPTION_PROVIDER).toBe('fake');
    expect(env).not.toHaveProperty('OPENAI_API_KEY');
  });

  it.each([
    ['missing', {}],
    ['empty', { OPENAI_API_KEY: '' }],
  ])('exits when the OpenAI key is %s for the openai provider', (_case, source) => {
    const { exit, stderr } = mockExit();

    expect(() => loadEnv(source)).toThrow('process.exit called');
    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/Set TRANSCRIPTION_PROVIDER=fake[\s\S]*at OPENAI_API_KEY/),
    );
  });

  it('exits with a readable message on invalid input', () => {
    const { exit, stderr } = mockExit();

    expect(() => loadEnv({ PORT: 'not-a-port', LOG_LEVEL: 'loud' })).toThrow('process.exit called');
    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringMatching(/PORT[\s\S]*LOG_LEVEL/));
  });
});
