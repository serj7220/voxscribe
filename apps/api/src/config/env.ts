import { z } from 'zod';

const positiveInt = z.coerce.number().int().positive();

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    // Real providers by default, so a misconfigured production server fails at startup instead
    // of silently answering with fake output. `.env.example` sets `fake` for local runs.
    TRANSCRIPTION_PROVIDER: z.enum(['openai', 'fake']).default('openai'),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_TRANSCRIBE_MODEL: z.string().min(1).default('gpt-4o-transcribe'),
    TRANSCRIBE_TIMEOUT_MS: positiveInt.default(120_000),
    // Longest audio per transcription request; longer recordings are split (ADR-0006).
    // `gpt-4o-transcribe` refuses more than 1400 s, and its 2,000 output tokens hold roughly
    // 10–15 minutes of speech — so 10 minutes, with a hard cap below the model's limit.
    TRANSCRIBE_SEGMENT_SEC: positiveInt.max(1380).default(600),
    LLM_PROVIDER: z.enum(['anthropic', 'fake']).default('anthropic'),
    ANTHROPIC_API_KEY: z.string().optional(),
    // Configurable so a cheaper model (e.g. `claude-haiku-4-5`) can be compared later.
    ANTHROPIC_MODEL: z.string().min(1).default('claude-sonnet-5'),
    LLM_TIMEOUT_MS: positiveInt.default(120_000),
    LLM_MAX_OUTPUT_TOKENS: positiveInt.default(8000),
    TRANSLATION_CHUNK_CHARS: positiveInt.default(12_000),
    TRANSLATION_CONCURRENCY: positiveInt.max(10).default(3),
    // Binary names resolve through PATH; set full paths if ffmpeg isn't on PATH.
    FFMPEG_PATH: z.string().min(1).default('ffmpeg'),
    FFPROBE_PATH: z.string().min(1).default('ffprobe'),
    // Parent of the per-job temp dirs; the OS temp dir when unset (or empty).
    TEMP_DIR: z
      .string()
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    // Simulated latency of every fake provider call, so job stages are visible in a local run.
    FAKE_DELAY_MS: z.coerce.number().int().nonnegative().default(0),
    MAX_CONCURRENT_JOBS: positiveInt.default(2),
    MAX_QUEUED_JOBS: z.coerce.number().int().nonnegative().default(10),
    // How long a finished job (and its result) stays readable.
    JOB_TTL_MS: positiveInt.default(30 * 60 * 1000),
  })
  // Reshape into unions on the provider variables: after checking `=== 'openai'`, TypeScript
  // knows OPENAI_API_KEY is a string, so consumers need no second runtime check.
  .transform(
    ({ TRANSCRIPTION_PROVIDER, OPENAI_API_KEY, LLM_PROVIDER, ANTHROPIC_API_KEY, ...rest }, ctx) => {
      // An empty value (`OPENAI_API_KEY=` copied from .env.example) counts as missing.
      const transcription =
        TRANSCRIPTION_PROVIDER === 'fake'
          ? { TRANSCRIPTION_PROVIDER }
          : OPENAI_API_KEY
            ? { TRANSCRIPTION_PROVIDER, OPENAI_API_KEY }
            : undefined;
      const llm =
        LLM_PROVIDER === 'fake'
          ? { LLM_PROVIDER }
          : ANTHROPIC_API_KEY
            ? { LLM_PROVIDER, ANTHROPIC_API_KEY }
            : undefined;

      // Both checks run before bailing out, so one start-up reports every missing key.
      if (!transcription) {
        addMissingKeyIssue(ctx, 'OPENAI_API_KEY', 'TRANSCRIPTION_PROVIDER', 'openai');
      }
      if (!llm) {
        addMissingKeyIssue(ctx, 'ANTHROPIC_API_KEY', 'LLM_PROVIDER', 'anthropic');
      }
      if (!transcription || !llm) {
        return z.NEVER;
      }
      return { ...rest, ...transcription, ...llm };
    },
  );

export type Env = z.output<typeof EnvSchema>;

function addMissingKeyIssue(
  ctx: z.RefinementCtx,
  key: string,
  providerVariable: string,
  provider: string,
) {
  ctx.addIssue({
    code: 'custom',
    path: [key],
    message: `Required when ${providerVariable}=${provider}. Set ${providerVariable}=fake to run without a key.`,
  });
}

/**
 * Validates the environment once at startup. On invalid input the process exits immediately
 * with a readable list of problems — better than failing later on the first request.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    // The logger is not configured yet (it depends on LOG_LEVEL), so write to stderr directly.
    console.error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
    process.exit(1);
  }
  return result.data;
}
