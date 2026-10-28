import { MAX_MEDIA_DURATION_SEC } from '@voxscribe/shared';
import { z } from 'zod';

const positiveInt = z.coerce.number().int().positive();

/** Unset or empty (`KEY=` copied from .env.example) → `undefined`. */
const optionalString = z
  .string()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

/** `a@x.com, B@y.com` →`['a@x.com', 'b@y.com']`; unset or empty → `[]`. */
const lowercaseList = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item !== ''),
  );

/** Scheme, host and port only: `Origin` headers are compared to it as strings. */
const origin = z.url({ protocol: /^https?$/ }).transform((value, ctx) => {
  const { origin: parsed } = new URL(value);
  if (value.replace(/\/$/, '') !== parsed) {
    ctx.addIssue({
      code: 'custom',
      message: `Must be an origin without a path, e.g. ${parsed}.`,
    });
    return z.NEVER;
  }
  return parsed;
});

/**
 * Express `trust proxy`: `false` (default — the app is reached directly), `true`, a number of
 * proxy hops, or a comma list of trusted addresses (see `AppOptions.trustProxy`).
 */
const trustProxy = z
  .string()
  .default('false')
  .transform((value): boolean | number | string => {
    if (value === 'true' || value === 'false') {
      return value === 'true';
    }
    return /^\d+$/.test(value) ? Number(value) : value;
  });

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
    // Longest recording accepted, in seconds. Can only lower the shared hard limit (60 min): the
    // upload size limits are sized for it. The browser reads it from `GET /api/config`.
    MAX_MEDIA_DURATION_SEC: positiveInt.max(MAX_MEDIA_DURATION_SEC).default(MAX_MEDIA_DURATION_SEC),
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
    TEMP_DIR: optionalString,
    // Simulated latency of every fake provider call, so job stages are visible in a local run.
    FAKE_DELAY_MS: z.coerce.number().int().nonnegative().default(0),
    MAX_CONCURRENT_JOBS: positiveInt.default(2),
    MAX_QUEUED_JOBS: z.coerce.number().int().nonnegative().default(10),
    // How long a finished job (and its result) stays readable.
    JOB_TTL_MS: positiveInt.default(30 * 60 * 1000),
    // Where the browser loads the app from: state-changing requests must come from it (CSRF).
    // The Vite dev server by default; production must set its HTTPS origin.
    APP_ORIGIN: origin.default('http://localhost:5173'),
    // Encrypts and signs the session cookie. Rotating it signs everyone out.
    SESSION_SECRET: z.string().min(32, 'Must be at least 32 characters long.'),
    SESSION_TTL_HOURS: positiveInt.default(168),
    // `dev` adds a sign-in without a provider for local work and tests; refused in production.
    AUTH_MODE: z.enum(['oidc', 'dev']).default('oidc'),
    TRUST_PROXY: trustProxy,
    ALLOWED_EMAILS: lowercaseList,
    // Without a leading `@`: `example.com` allows `ada@example.com`, not `ada@sub.example.com`.
    ALLOWED_EMAIL_DOMAINS: lowercaseList.transform((domains) =>
      domains.map((domain) => domain.replace(/^@/, '')),
    ),
    // Admins are always allowed, whether or not they are on the lists above.
    ADMIN_EMAILS: lowercaseList,
    // Budget, in minutes of audio per UTC day: per user (admins exempt; 0 = admins only) and for
    // everyone together, admins included.
    DAILY_MINUTES_PER_USER: z.coerce.number().int().nonnegative().default(30),
    GLOBAL_DAILY_MINUTES: positiveInt.default(180),
    // Sign-in providers: each one is on when both its client id and secret are set.
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    GITHUB_CLIENT_ID: optionalString,
    GITHUB_CLIENT_SECRET: optionalString,
    MICROSOFT_CLIENT_ID: optionalString,
    MICROSOFT_CLIENT_SECRET: optionalString,
    // Which Microsoft accounts may sign in: `common` (work, school and personal), `organizations`,
    // `consumers`, or one tenant's id or domain.
    MICROSOFT_TENANT: z
      .string()
      .regex(/^[\w.-]+$/, 'A tenant id, a domain, or common / organizations / consumers.')
      .default('common'),
  })
  // Reshape into unions on the provider variables: after checking `=== 'openai'`, TypeScript
  // knows OPENAI_API_KEY is a string, so consumers need no second runtime check.
  .transform(
    (
      {
        TRANSCRIPTION_PROVIDER,
        OPENAI_API_KEY,
        LLM_PROVIDER,
        ANTHROPIC_API_KEY,
        GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET,
        GITHUB_CLIENT_ID,
        GITHUB_CLIENT_SECRET,
        MICROSOFT_CLIENT_ID,
        MICROSOFT_CLIENT_SECRET,
        MICROSOFT_TENANT,
        ...rest
      },
      ctx,
    ) => {
      // Half a pair is a typo, not "provider off": fail rather than silently hide its button.
      const google = clientPair(ctx, 'GOOGLE', GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
      const github = clientPair(ctx, 'GITHUB', GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET);
      const microsoft = clientPair(ctx, 'MICROSOFT', MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET);
      const AUTH_PROVIDERS: AuthProvidersConfig = {
        ...(google && { google }),
        ...(github && { github }),
        ...(microsoft && { microsoft: { ...microsoft, tenant: MICROSOFT_TENANT } }),
      };
      const providersValid = google !== null && github !== null && microsoft !== null;

      // Production safety, reported together with the missing keys below.
      let productionSafe = providersValid;
      if (rest.NODE_ENV === 'production') {
        if (rest.AUTH_MODE === 'dev') {
          productionSafe = false;
          ctx.addIssue({
            code: 'custom',
            path: ['AUTH_MODE'],
            message: 'The dev login lets anyone sign in as anyone: it is refused in production.',
          });
        }
        if (!rest.APP_ORIGIN.startsWith('https://')) {
          productionSafe = false;
          ctx.addIssue({
            code: 'custom',
            path: ['APP_ORIGIN'],
            message: 'Must be an https:// origin in production (the session cookie is Secure).',
          });
        }
      }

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
      if (!transcription || !llm || !productionSafe) {
        return z.NEVER;
      }
      return { ...rest, AUTH_PROVIDERS, ...transcription, ...llm };
    },
  );

export type Env = z.output<typeof EnvSchema>;

export interface OAuthClientConfig {
  clientId: string;
  clientSecret: string;
}

/** The sign-in providers this server has credentials for; a missing key = provider off. */
export interface AuthProvidersConfig {
  google?: OAuthClientConfig;
  github?: OAuthClientConfig;
  microsoft?: OAuthClientConfig & { tenant: string };
}

/** Both set → the pair; neither → `undefined` (off); only one → an issue and `null`. */
function clientPair(
  ctx: z.RefinementCtx,
  prefix: string,
  clientId: string | undefined,
  clientSecret: string | undefined,
): OAuthClientConfig | undefined | null {
  if (clientId && clientSecret) {
    return { clientId, clientSecret };
  }
  if (!clientId && !clientSecret) {
    return undefined;
  }
  const missing = clientId ? `${prefix}_CLIENT_SECRET` : `${prefix}_CLIENT_ID`;
  ctx.addIssue({
    code: 'custom',
    path: [missing],
    message: `Set both ${prefix}_CLIENT_ID and ${prefix}_CLIENT_SECRET, or neither to turn the provider off.`,
  });
  return null;
}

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
