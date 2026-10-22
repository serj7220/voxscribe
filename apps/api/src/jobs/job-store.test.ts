import {
  type JobEvent,
  JobIdSchema,
  type SummaryResponse,
  type TranscribeResponse,
} from '@voxscribe/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import { createJobStore, type JobStore, toSnapshot } from './job-store';

const result: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'Hello.',
  models: { transcription: 'fake' },
  processingMs: 5,
};

const TTL_MS = 60_000;

let store: JobStore;

function addJob() {
  const job = store.create({ ownerId: 'user-1', requestId: 'req-1' });
  const events: JobEvent[] = [];
  store.subscribe(job.id, (event) => events.push(event));
  return { id: job.id, events };
}

beforeEach(() => {
  // Fake timers before the store exists, so its TTL timers are fake too.
  vi.useFakeTimers();
  store = createJobStore({ ttlMs: TTL_MS });
});

afterEach(() => {
  store.dispose();
  vi.useRealTimers();
});

describe('createJobStore', () => {
  it('creates a pending job in the queued stage', () => {
    const { id } = addJob();

    const job = store.get(id);

    expect(JobIdSchema.safeParse(id).success).toBe(true);
    expect(job).toMatchObject({ id, status: 'pending', stage: 'queued', ownerId: 'user-1' });
    expect(job?.createdAt).toBe(job?.updatedAt);
  });

  it('keeps the owner and the request id out of the snapshot', () => {
    const { id } = addJob();
    const job = store.get(id);
    if (!job) {
      throw new Error('job not found');
    }

    expect(toSnapshot(job)).not.toHaveProperty('ownerId');
    expect(toSnapshot(job)).not.toHaveProperty('requestId');
  });

  it('records stages and progress and emits them in order', () => {
    const { id, events } = addJob();

    store.setStage(id, 'transcribing');
    store.setStage(id, 'translating');
    store.setProgress(id, { done: 0, total: 2 });
    store.setProgress(id, { done: 1, total: 2 });
    store.complete(id, result);

    expect(events).toEqual([
      { type: 'stage', stage: 'transcribing' },
      { type: 'stage', stage: 'translating' },
      { type: 'progress', stage: 'translating', done: 0, total: 2 },
      { type: 'progress', stage: 'translating', done: 1, total: 2 },
      { type: 'completed', result },
    ]);
    expect(store.get(id)).toMatchObject({ status: 'completed', stage: 'translating', result });
    expect(store.get(id)).not.toHaveProperty('progress');
  });

  it('clears the progress when the next stage starts', () => {
    const { id } = addJob();
    store.setStage(id, 'translating');
    store.setProgress(id, { done: 1, total: 2 });

    store.setStage(id, 'summarizing');

    expect(store.get(id)).not.toHaveProperty('progress');
  });

  it('replaces the job object on every change instead of mutating it', () => {
    const { id } = addJob();
    const before = store.get(id);

    store.setStage(id, 'transcribing');

    expect(before).toMatchObject({ status: 'pending' });
    expect(store.get(id)).toMatchObject({ status: 'running' });
  });

  it('adds the request id to the error of a failed job', () => {
    const { id, events } = addJob();
    store.setStage(id, 'transcribing');

    store.fail(id, { code: 'UPSTREAM_ERROR', message: 'Failed.' });

    const error = { code: 'UPSTREAM_ERROR', message: 'Failed.', requestId: 'req-1' };
    expect(events.at(-1)).toEqual({ type: 'failed', error });
    expect(store.get(id)).toMatchObject({ status: 'failed', stage: 'transcribing', error });
  });

  it('cancels a job that is still queued with JOB_CANCELLED', () => {
    const { id, events } = addJob();

    store.cancel(id);

    expect(events).toEqual([{ type: 'cancelled' }]);
    expect(store.get(id)).toMatchObject({
      status: 'cancelled',
      stage: 'queued',
      error: { code: 'JOB_CANCELLED', requestId: 'req-1' },
    });
  });

  it('refuses to change a finished job', () => {
    const { id } = addJob();
    store.cancel(id);

    expect(() => {
      store.setStage(id, 'transcribing');
    }).toThrow(/already cancelled/);
    expect(() => {
      store.complete(id, result);
    }).toThrow(/already cancelled/);
  });

  it('refuses progress before a stage has started', () => {
    const { id } = addJob();

    expect(() => {
      store.setProgress(id, { done: 0, total: 1 });
    }).toThrow(/before it started a stage/);
  });

  it('rejects a change the shared contract does not allow and keeps the old state', () => {
    const { id, events } = addJob();
    store.setStage(id, 'translating');

    expect(() => {
      store.setProgress(id, { done: 3, total: 2 });
    }).toThrow(ZodError);
    expect(store.get(id)).not.toHaveProperty('progress');
    expect(events).toHaveLength(1);
  });

  it('stops notifying a listener after unsubscribe, and after the final event', () => {
    const { id } = addJob();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(id, listener);

    store.setStage(id, 'transcribing');
    unsubscribe?.();
    store.setStage(id, 'summarizing');

    expect(listener).toHaveBeenCalledOnce();
  });

  it('returns undefined when subscribing to an unknown job', () => {
    expect(store.subscribe('missing', vi.fn())).toBeUndefined();
  });

  describe('setSummary', () => {
    const summary: SummaryResponse = {
      lang: 'auto',
      summary: 'A greeting.',
      model: 'fake',
      usage: { llmInputTokens: 10, llmOutputTokens: 3 },
      processingMs: 4,
    };

    function addCompletedJob() {
      const added = addJob();
      store.setStage(added.id, 'transcribing');
      store.complete(added.id, result);
      return added;
    }

    it('keeps the summary of a completed job out of the snapshot and emits nothing', () => {
      const { id, events } = addCompletedJob();
      const before = store.get(id);

      store.setSummary(id, summary);

      const job = store.get(id);
      expect(job?.summary).toEqual(summary);
      expect(job?.updatedAt).toBe(before?.updatedAt);
      expect(job && toSnapshot(job)).not.toHaveProperty('summary');
      expect(events.map(({ type }) => type)).toEqual(['stage', 'completed']);
    });

    it('refuses a job that has not completed', () => {
      const { id } = addJob();
      store.setStage(id, 'transcribing');

      expect(() => {
        store.setSummary(id, summary);
      }).toThrow(/only a completed job gets a summary/);
    });

    it('rejects a summary the shared contract does not allow', () => {
      const { id } = addCompletedJob();

      expect(() => {
        store.setSummary(id, { ...summary, processingMs: -1 });
      }).toThrow(ZodError);
      expect(store.get(id)).not.toHaveProperty('summary');
    });
  });

  it('removes a finished job after the TTL and keeps an unfinished one', () => {
    const { id: finished } = addJob();
    const { id: running } = addJob();
    store.setStage(running, 'transcribing');
    store.setStage(finished, 'transcribing');
    store.complete(finished, result);

    vi.advanceTimersByTime(TTL_MS - 1);
    expect(store.get(finished)).toBeDefined();

    vi.advanceTimersByTime(1);
    expect(store.get(finished)).toBeUndefined();
    expect(store.get(running)).toBeDefined();
  });
});
