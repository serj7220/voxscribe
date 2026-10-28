import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadEnv } from './env';

const SESSION_SECRET = 's'.repeat(32);
const KEYS = { OPENAI_API_KEY: 'sk-test', ANTHROPIC_API_KEY: 'sk-ant-test', SESSION_SECRET };
const FAKES = { TRANSCRIPTION_PROVIDER: 'fake', LLM_PROVIDER: 'fake', SESSION_SECRET };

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
    expect(loadEnv(KEYS)).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      LOG_LEVEL: 'info',
      TRANSCRIPTION_PROVIDER: 'openai',
      OPENAI_API_KEY: 'sk-test',
      OPENAI_TRANSCRIBE_MODEL: 'gpt-4o-transcribe',
      TRANSCRIBE_TIMEOUT_MS: 120_000,
      TRANSCRIBE_SEGMENT_SEC: 600,
      MAX_MEDIA_DURATION_SEC: 3600,
      LLM_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'sk-ant-test',
      ANTHROPIC_MODEL: 'claude-sonnet-5',
      LLM_TIMEOUT_MS: 120_000,
      LLM_MAX_OUTPUT_TOKENS: 8000,
      TRANSLATION_CHUNK_CHARS: 12_000,
      TRANSLATION_CONCURRENCY: 3,
      FFMPEG_PATH: 'ffmpeg',
      FFPROBE_PATH: 'ffprobe',
      FAKE_DELAY_MS: 0,
      MAX_CONCURRENT_JOBS: 2,
      MAX_QUEUED_JOBS: 10,
      JOB_TTL_MS: 1_800_000,
      APP_ORIGIN: 'http://localhost:5173',
      SESSION_SECRET,
      SESSION_TTL_HOURS: 168,
      AUTH_MODE: 'oidc',
      TRUST_PROXY: false,
      ALLOWED_EMAILS: [],
      ALLOWED_EMAIL_DOMAINS: [],
      ADMIN_EMAILS: [],
      DAILY_MINUTES_PER_USER: 30,
      GLOBAL_DAILY_MINUTES: 180,
      AUTH_PROVIDERS: {},
    });
  });

  it('reads the media and job settings', () => {
    const env = loadEnv({
      ...FAKES,
      FFMPEG_PATH: 'C:\\ffmpeg\\bin\\ffmpeg.exe',
      TEMP_DIR: 'D:\\tmp',
      MAX_CONCURRENT_JOBS: '4',
      MAX_QUEUED_JOBS: '0',
      JOB_TTL_MS: '60000',
    });

    expect(env).toMatchObject({
      FFMPEG_PATH: 'C:\\ffmpeg\\bin\\ffmpeg.exe',
      TEMP_DIR: 'D:\\tmp',
      MAX_CONCURRENT_JOBS: 4,
      MAX_QUEUED_JOBS: 0,
      JOB_TTL_MS: 60_000,
    });
  });

  it('keeps TRANSCRIBE_SEGMENT_SEC below the model limit of 1400 s', () => {
    expect(loadEnv({ ...FAKES, TRANSCRIBE_SEGMENT_SEC: '1380' }).TRANSCRIBE_SEGMENT_SEC).toBe(1380);

    const { exit } = mockExit();
    expect(() => loadEnv({ ...FAKES, TRANSCRIBE_SEGMENT_SEC: '1500' })).toThrow(
      'process.exit called',
    );
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('lets MAX_MEDIA_DURATION_SEC lower the limit, not raise it', () => {
    expect(loadEnv({ ...FAKES, MAX_MEDIA_DURATION_SEC: '60' }).MAX_MEDIA_DURATION_SEC).toBe(60);

    const { stderr } = mockExit();
    expect(() => loadEnv({ ...FAKES, MAX_MEDIA_DURATION_SEC: '3601' })).toThrow(
      'process.exit called',
    );
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('MAX_MEDIA_DURATION_SEC'));
  });

  it('treats an empty TEMP_DIR as unset', () => {
    expect(loadEnv({ ...FAKES, TEMP_DIR: '' }).TEMP_DIR).toBeUndefined();
  });

  it('coerces numbers from strings', () => {
    const env = loadEnv({
      ...FAKES,
      PORT: '8080',
      TRANSCRIBE_TIMEOUT_MS: '5000',
      TRANSLATION_CHUNK_CHARS: '3000',
    });

    expect(env.PORT).toBe(8080);
    expect(env.TRANSCRIBE_TIMEOUT_MS).toBe(5000);
    expect(env.TRANSLATION_CHUNK_CHARS).toBe(3000);
  });

  it('accepts the fake providers without API keys', () => {
    const env = loadEnv(FAKES);

    expect(env).toMatchObject(FAKES);
    expect(env).not.toHaveProperty('OPENAI_API_KEY');
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY');
  });

  it.each([
    ['missing', {}],
    ['empty', { OPENAI_API_KEY: '' }],
  ])('exits when the OpenAI key is %s for the openai provider', (_case, source) => {
    const { exit, stderr } = mockExit();

    expect(() => loadEnv({ LLM_PROVIDER: 'fake', SESSION_SECRET, ...source })).toThrow(
      'process.exit called',
    );
    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/Set TRANSCRIPTION_PROVIDER=fake[\s\S]*at OPENAI_API_KEY/),
    );
  });

  it.each([
    ['missing', {}],
    ['empty', { ANTHROPIC_API_KEY: '' }],
  ])('exits when the Anthropic key is %s for the anthropic provider', (_case, source) => {
    const { exit, stderr } = mockExit();

    expect(() => loadEnv({ TRANSCRIPTION_PROVIDER: 'fake', SESSION_SECRET, ...source })).toThrow(
      'process.exit called',
    );
    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/Set LLM_PROVIDER=fake[\s\S]*at ANTHROPIC_API_KEY/),
    );
  });

  it('reports both missing keys at once', () => {
    const { stderr } = mockExit();

    expect(() => loadEnv({ SESSION_SECRET })).toThrow('process.exit called');
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/OPENAI_API_KEY[\s\S]*ANTHROPIC_API_KEY/),
    );
  });

  it('reads the auth settings, normalising the lists', () => {
    const env = loadEnv({
      ...FAKES,
      APP_ORIGIN: 'https://voxscribe.example.com/',
      SESSION_TTL_HOURS: '12',
      AUTH_MODE: 'dev',
      ALLOWED_EMAILS: ' Ada@Example.com, ,grace@example.com ',
      ALLOWED_EMAIL_DOMAINS: '@Team.dev,example.org',
      ADMIN_EMAILS: 'ROOT@example.com',
    });

    expect(env).toMatchObject({
      APP_ORIGIN: 'https://voxscribe.example.com',
      SESSION_TTL_HOURS: 12,
      AUTH_MODE: 'dev',
      ALLOWED_EMAILS: ['ada@example.com', 'grace@example.com'],
      ALLOWED_EMAIL_DOMAINS: ['team.dev', 'example.org'],
      ADMIN_EMAILS: ['root@example.com'],
    });
  });

  it('turns on the providers whose client id and secret are both set', () => {
    const env = loadEnv({
      ...FAKES,
      GOOGLE_CLIENT_ID: 'g-id',
      GOOGLE_CLIENT_SECRET: 'g-secret',
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
      MICROSOFT_CLIENT_ID: 'm-id',
      MICROSOFT_CLIENT_SECRET: 'm-secret',
      MICROSOFT_TENANT: 'consumers',
    });

    expect(env.AUTH_PROVIDERS).toEqual({
      google: { clientId: 'g-id', clientSecret: 'g-secret' },
      microsoft: { clientId: 'm-id', clientSecret: 'm-secret', tenant: 'consumers' },
    });
    expect(env).not.toHaveProperty('GOOGLE_CLIENT_SECRET');
  });

  it('uses the common Microsoft tenant by default', () => {
    const env = loadEnv({ ...FAKES, MICROSOFT_CLIENT_ID: 'm', MICROSOFT_CLIENT_SECRET: 's' });

    expect(env.AUTH_PROVIDERS.microsoft?.tenant).toBe('common');
  });

  it.each([
    ['a secret without an id', { GITHUB_CLIENT_SECRET: 's' }, 'GITHUB_CLIENT_ID'],
    ['an id without a secret', { GOOGLE_CLIENT_ID: 'g' }, 'GOOGLE_CLIENT_SECRET'],
  ])('exits on %s', (_case, source, missing) => {
    const { stderr } = mockExit();

    expect(() => loadEnv({ ...FAKES, ...source })).toThrow('process.exit called');
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining(`at ${missing}`));
  });

  it('exits on a Microsoft tenant that is not an id or a domain', () => {
    const { stderr } = mockExit();

    expect(() => loadEnv({ ...FAKES, MICROSOFT_TENANT: 'common/../x' })).toThrow(
      'process.exit called',
    );
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('MICROSOFT_TENANT'));
  });

  it.each([
    ['false', false],
    ['true', true],
    ['2', 2],
    ['loopback, 10.0.0.0/8', 'loopback, 10.0.0.0/8'],
  ])('reads TRUST_PROXY=%s', (value, expected) => {
    expect(loadEnv({ ...FAKES, TRUST_PROXY: value }).TRUST_PROXY).toEqual(expected);
  });

  it.each([
    ['missing', {}],
    ['shorter than 32 characters', { SESSION_SECRET: 's'.repeat(31) }],
  ])('exits when SESSION_SECRET is %s', (_case, source) => {
    const { stderr } = mockExit();

    expect(() =>
      loadEnv({ TRANSCRIPTION_PROVIDER: 'fake', LLM_PROVIDER: 'fake', ...source }),
    ).toThrow('process.exit called');
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('SESSION_SECRET'));
  });

  it.each([
    ['a path', 'http://localhost:5173/app'],
    ['another scheme', 'ftp://localhost'],
    ['not a URL', 'localhost:5173'],
  ])('exits when APP_ORIGIN has %s', (_case, APP_ORIGIN) => {
    const { stderr } = mockExit();

    expect(() => loadEnv({ ...FAKES, APP_ORIGIN })).toThrow('process.exit called');
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('APP_ORIGIN'));
  });

  it('refuses the dev login in production', () => {
    const { stderr } = mockExit();

    expect(() =>
      loadEnv({
        ...FAKES,
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://voxscribe.example.com',
        AUTH_MODE: 'dev',
      }),
    ).toThrow('process.exit called');
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/refused in production[\s\S]*AUTH_MODE/),
    );
  });

  it('requires an https APP_ORIGIN in production', () => {
    const { stderr } = mockExit();

    expect(() => loadEnv({ ...FAKES, NODE_ENV: 'production' })).toThrow('process.exit called');
    expect(stderr).toHaveBeenCalledWith(expect.stringMatching(/https:\/\/[\s\S]*APP_ORIGIN/));
  });

  it('starts in production with OIDC and an https origin', () => {
    const env = loadEnv({
      ...FAKES,
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://voxscribe.example.com',
    });

    expect(env).toMatchObject({ NODE_ENV: 'production', AUTH_MODE: 'oidc' });
  });

  it('exits with a readable message on invalid input', () => {
    const { exit, stderr } = mockExit();

    expect(() =>
      loadEnv({ ...FAKES, PORT: 'not-a-port', LOG_LEVEL: 'loud', TRANSLATION_CONCURRENCY: '0' }),
    ).toThrow('process.exit called');
    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/PORT[\s\S]*LOG_LEVEL[\s\S]*TRANSLATION_CONCURRENCY/),
    );
  });
});
