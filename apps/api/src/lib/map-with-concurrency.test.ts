import { setTimeout as delay } from 'node:timers/promises';

import { describe, expect, it, vi } from 'vitest';

import { mapWithConcurrency } from './map-with-concurrency';

/** Tracks how many calls run at the same time. */
function createProbe() {
  let running = 0;
  let maxRunning = 0;
  return {
    get maxRunning() {
      return maxRunning;
    },
    async run<R>(ms: number, value: R, signal?: AbortSignal): Promise<R> {
      running++;
      maxRunning = Math.max(maxRunning, running);
      try {
        await delay(ms, undefined, { signal });
        return value;
      } finally {
        running--;
      }
    },
  };
}

describe('mapWithConcurrency', () => {
  it('returns results in input order when calls finish out of order', async () => {
    const delays = [30, 5, 20, 0, 10];

    const results = await mapWithConcurrency(delays, 3, async (ms, index) => {
      await delay(ms);
      return `#${index}`;
    });

    expect(results).toEqual(['#0', '#1', '#2', '#3', '#4']);
  });

  it.each([1, 2, 3])('never runs more than %i calls at once', async (limit) => {
    const probe = createProbe();

    await mapWithConcurrency([5, 1, 8, 3, 2, 6, 4], limit, (ms) => probe.run(ms, ms));

    expect(probe.maxRunning).toBe(limit);
  });

  it('handles an empty list without calling fn', async () => {
    const fn = vi.fn();

    await expect(mapWithConcurrency([], 3, fn)).resolves.toEqual([]);
    expect(fn).not.toHaveBeenCalled();
  });

  it('rejects with the first error, aborts running calls and starts no new ones', async () => {
    const started: number[] = [];
    const aborted: number[] = [];
    const failure = new Error('chunk 1 failed');

    const result = mapWithConcurrency([0, 1, 2, 3], 2, async (_item, index, signal) => {
      started.push(index);
      if (index === 1) {
        await delay(5);
        throw failure;
      }
      try {
        await delay(1000, undefined, { signal });
      } catch (error) {
        aborted.push(index);
        throw error;
      }
      return index;
    });

    await expect(result).rejects.toBe(failure);
    expect(started).toEqual([0, 1]);
    expect(aborted).toEqual([0]);
  });

  it('stops when the outer signal is aborted', async () => {
    const controller = new AbortController();
    const started: number[] = [];

    const result = mapWithConcurrency(
      [0, 1, 2],
      1,
      async (_item, index, signal) => {
        started.push(index);
        controller.abort();
        await delay(1000, undefined, { signal });
      },
      controller.signal,
    );

    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(started).toEqual([0]);
  });

  it('rejects without calling fn when the signal is already aborted', async () => {
    const fn = vi.fn();

    await expect(mapWithConcurrency([1], 1, fn, AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fn).not.toHaveBeenCalled();
  });

  it.each([0, 1.5])('rejects limit = %d', async (limit) => {
    await expect(mapWithConcurrency([1], limit, vi.fn())).rejects.toBeInstanceOf(RangeError);
  });
});
