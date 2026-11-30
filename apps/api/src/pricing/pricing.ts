import type { Logger } from 'pino';

/**
 * Prices for the cost **estimate** on the admin page. The providers' own Usage pages are the
 * source of truth: OpenAI bills transcription by tokens (the per-minute figure is OpenAI's own
 * estimate), and both providers change prices. Update the table — with `asOf` — when they do.
 */

export interface Price {
  /** When the price was read from `source` (YYYY-MM-DD). */
  asOf: string;
  source: string;
}

export interface TranscriptionPrice extends Price {
  usdPerAudioMinute: number;
}

export interface LlmPrice extends Price {
  usdPerMillionInputTokens: number;
  usdPerMillionOutputTokens: number;
}

const OPENAI_PRICING = 'https://developers.openai.com/api/docs/pricing';
const ANTHROPIC_PRICING = 'https://platform.claude.com/docs/en/about-claude/pricing';

/** The fake providers (dev and tests) cost nothing; listed so they don't warn as unknown. */
const FREE: Price = { asOf: '2026-11-28', source: 'fake provider' };

const openai = (usdPerAudioMinute: number): TranscriptionPrice => ({
  usdPerAudioMinute,
  asOf: '2026-11-28',
  source: OPENAI_PRICING,
});

const anthropic = (inputUsd: number, outputUsd: number): LlmPrice => ({
  usdPerMillionInputTokens: inputUsd,
  usdPerMillionOutputTokens: outputUsd,
  asOf: '2026-11-28',
  source: ANTHROPIC_PRICING,
});

/** Per minute of audio; the models `OPENAI_TRANSCRIBE_MODEL` may name. */
export const TRANSCRIPTION_PRICES: Readonly<Record<string, TranscriptionPrice>> = {
  'gpt-4o-transcribe': openai(0.006),
  'gpt-4o-mini-transcribe': openai(0.003),
  'whisper-1': openai(0.006),
  fake: { ...FREE, usdPerAudioMinute: 0 },
};

/**
 * Standard (not batch, no cache) rates; we don't use prompt caching. The models
 * `ANTHROPIC_MODEL` is likely to name.
 */
export const LLM_PRICES: Readonly<Record<string, LlmPrice>> = {
  'claude-sonnet-5': anthropic(2, 10),
  'claude-haiku-4-5': anthropic(1, 5),
  'claude-opus-5': anthropic(5, 25),
  'claude-opus-5-5': anthropic(4, 20),
  fake: { ...FREE, usdPerMillionInputTokens: 0, usdPerMillionOutputTokens: 0 },
};

/** The oldest `asOf` in the tables — shown next to the costs, so a stale table is visible. */
export const PRICES_AS_OF: string = [
  ...Object.values(TRANSCRIPTION_PRICES),
  ...Object.values(LLM_PRICES),
].reduce((oldest, { asOf }) => (asOf < oldest ? asOf : oldest), '9999-12-31');

export interface TokenCounts {
  in: number;
  out: number;
}

export interface JobCostInput {
  transcriptionModel: string;
  /** The minutes charged to the quota — the length sent to the provider. */
  audioMin: number;
  /** Only when the job made LLM calls. */
  llm?: { model: string; tokens: TokenCounts };
}

export interface CostEstimator {
  /** `null` when a model has no price in the table. */
  job(input: JobCostInput): number | null;
  summary(input: { model: string; tokens: TokenCounts }): number | null;
}

export interface CostEstimatorOptions {
  logger: Logger;
  transcriptionPrices?: Readonly<Record<string, TranscriptionPrice>>;
  llmPrices?: Readonly<Record<string, LlmPrice>>;
}

/** Micro-dollars are plenty for an estimate and keep the JSON lines short. */
const roundUsd = (usd: number) => Math.round(usd * 1e6) / 1e6;

export function createCostEstimator({
  logger,
  transcriptionPrices = TRANSCRIPTION_PRICES,
  llmPrices = LLM_PRICES,
}: CostEstimatorOptions): CostEstimator {
  const warned = new Set<string>();

  /** Once per model: the cost is unknown for every job until the table gets the price. */
  const unknown = (kind: 'transcription' | 'llm', model: string) => {
    const key = `${kind}:${model}`;
    if (!warned.has(key)) {
      warned.add(key);
      logger.warn({ kind, model }, 'No price for this model — its cost is not estimated');
    }
    return null;
  };

  const llmCost = (model: string, tokens: TokenCounts) => {
    const price = llmPrices[model];
    if (!price) {
      return unknown('llm', model);
    }
    return (
      (tokens.in * price.usdPerMillionInputTokens + tokens.out * price.usdPerMillionOutputTokens) /
      1_000_000
    );
  };

  return {
    job({ transcriptionModel, audioMin, llm }) {
      const price = transcriptionPrices[transcriptionModel];
      const transcription = price
        ? audioMin * price.usdPerAudioMinute
        : unknown('transcription', transcriptionModel);
      const llmUsd = llm ? llmCost(llm.model, llm.tokens) : 0;
      if (transcription === null || llmUsd === null) {
        return null;
      }
      return roundUsd(transcription + llmUsd);
    },

    summary({ model, tokens }) {
      const usd = llmCost(model, tokens);
      return usd === null ? null : roundUsd(usd);
    },
  };
}
