import { z } from 'zod';

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    // `openai` by default, so a misconfigured production server fails at startup instead of
    // silently answering with fake transcripts. `.env.example` sets `fake` for local runs.
    TRANSCRIPTION_PROVIDER: z.enum(['openai', 'fake']).default('openai'),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_TRANSCRIBE_MODEL: z.string().min(1).default('gpt-4o-transcribe'),
    TRANSCRIBE_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  })
  // Reshape into a union on TRANSCRIPTION_PROVIDER: after checking `=== 'openai'`, TypeScript
  // knows OPENAI_API_KEY is a string, so consumers need no second runtime check.
  .transform(({ TRANSCRIPTION_PROVIDER, OPENAI_API_KEY, ...rest }, ctx) => {
    if (TRANSCRIPTION_PROVIDER === 'fake') {
      return { ...rest, TRANSCRIPTION_PROVIDER };
    }
    // An empty value (`OPENAI_API_KEY=` copied from .env.example) counts as missing.
    if (!OPENAI_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['OPENAI_API_KEY'],
        message:
          'Required when TRANSCRIPTION_PROVIDER=openai. Set TRANSCRIPTION_PROVIDER=fake to run without a key.',
      });
      return z.NEVER;
    }
    return { ...rest, TRANSCRIPTION_PROVIDER, OPENAI_API_KEY };
  });

export type Env = z.output<typeof EnvSchema>;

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
