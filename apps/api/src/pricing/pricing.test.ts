import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';

import { createCostEstimator, LLM_PRICES, PRICES_AS_OF, TRANSCRIPTION_PRICES } from './pricing';

function createEstimator() {
  const logger = pino({ level: 'silent' });
  const warn = vi.spyOn(logger, 'warn');
  return { costs: createCostEstimator({ logger }), warn };
}

describe('createCostEstimator', () => {
  it('prices transcription by the minute', () => {
    const { costs } = createEstimator();
    // 10 min × $0.006
    expect(costs.job({ transcriptionModel: 'gpt-4o-transcribe', audioMin: 10 })).toBe(0.06);
  });

  it('adds the LLM tokens of a translation or a summary', () => {
    const { costs } = createEstimator();
    // 6.5 min × $0.006 + (1500 × $2 + 1600 × $10) / 1M = 0.039 + 0.019
    expect(
      costs.job({
        transcriptionModel: 'gpt-4o-transcribe',
        audioMin: 6.5,
        llm: { model: 'claude-sonnet-5', tokens: { in: 1500, out: 1600 } },
      }),
    ).toBe(0.058);
  });

  it('prices a summary call by its tokens', () => {
    const { costs } = createEstimator();
    // (1_000_000 × $1 + 200_000 × $5) / 1M
    expect(
      costs.summary({ model: 'claude-haiku-4-5', tokens: { in: 1_000_000, out: 200_000 } }),
    ).toBe(2);
  });

  it('rounds to micro-dollars', () => {
    const { costs } = createEstimator();
    expect(costs.job({ transcriptionModel: 'gpt-4o-transcribe', audioMin: 0.133 })).toBe(0.000798);
  });

  it('counts the fake providers as free', () => {
    const { costs, warn } = createEstimator();
    expect(
      costs.job({
        transcriptionModel: 'fake',
        audioMin: 30,
        llm: { model: 'fake', tokens: { in: 100, out: 100 } },
      }),
    ).toBe(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns null for an unknown model and warns once per model', () => {
    const { costs, warn } = createEstimator();
    const job = {
      transcriptionModel: 'gpt-4o-transcribe',
      audioMin: 1,
      llm: { model: 'claude-future-9', tokens: { in: 1, out: 1 } },
    };

    expect(costs.job(job)).toBeNull();
    expect(costs.job(job)).toBeNull();
    expect(costs.summary({ model: 'claude-future-9', tokens: { in: 1, out: 1 } })).toBeNull();
    expect(costs.job({ transcriptionModel: 'whisper-9', audioMin: 1 })).toBeNull();

    expect(warn.mock.calls.map(([fields]) => fields)).toEqual([
      { kind: 'llm', model: 'claude-future-9' },
      { kind: 'transcription', model: 'whisper-9' },
    ]);
  });
});

describe('PRICES_AS_OF', () => {
  it('is the oldest date in the price tables', () => {
    const dates = [...Object.values(TRANSCRIPTION_PRICES), ...Object.values(LLM_PRICES)].map(
      ({ asOf }) => asOf,
    );

    expect(dates).toContain(PRICES_AS_OF);
    expect(dates.every((date) => date >= PRICES_AS_OF)).toBe(true);
  });
});
