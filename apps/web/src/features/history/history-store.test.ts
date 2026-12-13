import type { SummaryResponse, TranscribeResponse } from '@voxscribe/shared';
import { IDBFactory } from 'fake-indexeddb';
import { createStore, set } from 'idb-keyval';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createHistoryStore, HISTORY_LIMIT, HistoryUnavailableError } from './history-store';

const ADA = 'dev:ada@example.com';
const EVE = 'dev:eve@example.com';

const result: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'en',
  transcript: 'Hello, world.',
  models: { transcription: 'fake' },
  processingMs: 1200,
  durationSec: 125,
};

const summary: SummaryResponse = {
  lang: 'en',
  summary: 'A greeting.',
  model: 'fake',
  usage: { llmInputTokens: 10, llmOutputTokens: 3 },
  processingMs: 300,
};

/** `2026-12-13T10:00:00Z` plus `minutes` — later entries are newer. */
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 13, 10, minutes)).toISOString();
const entryId = (n: number) => `job-${String(n).padStart(2, '0')}`;

beforeEach(() => {
  // A fresh, empty IndexedDB per test (`unstubGlobals` puts the original back).
  vi.stubGlobal('indexedDB', new IDBFactory());
});

describe('history store', () => {
  it('lists the saved results newest first', async () => {
    const history = createHistoryStore();

    await history.add(ADA, { id: 'a', savedAt: at(1), result });
    await history.add(ADA, { id: 'b', savedAt: at(2), result });

    const entries = await history.list(ADA);
    expect(entries.map((entry) => entry.id)).toEqual(['b', 'a']);
    expect(entries[0]).toEqual({ v: 1, id: 'b', userId: ADA, savedAt: at(2), result });
  });

  it(`keeps only the newest ${String(HISTORY_LIMIT)} results`, async () => {
    const history = createHistoryStore();

    for (let n = 1; n <= HISTORY_LIMIT + 2; n += 1) {
      await history.add(ADA, { id: entryId(n), savedAt: at(n), result });
    }

    const ids = (await history.list(ADA)).map((entry) => entry.id);
    expect(ids).toHaveLength(HISTORY_LIMIT);
    expect(ids[0]).toBe(entryId(HISTORY_LIMIT + 2));
    expect(ids).not.toContain(entryId(1));
    expect(ids).not.toContain(entryId(2));
  });

  it('keeps each account’s history apart, also when clearing', async () => {
    const history = createHistoryStore();
    await history.add(ADA, { id: 'a', savedAt: at(1), result });
    await history.add(EVE, { id: 'e', savedAt: at(2), result });

    expect((await history.list(ADA)).map((entry) => entry.id)).toEqual(['a']);

    await history.clear(ADA);

    expect(await history.list(ADA)).toEqual([]);
    expect((await history.list(EVE)).map((entry) => entry.id)).toEqual(['e']);
  });

  it('deletes one entry', async () => {
    const history = createHistoryStore();
    await history.add(ADA, { id: 'a', savedAt: at(1), result });
    await history.add(ADA, { id: 'b', savedAt: at(2), result });

    await history.remove(ADA, 'a');

    expect((await history.list(ADA)).map((entry) => entry.id)).toEqual(['b']);
  });

  it('adds a summary; saving the result again keeps the summary and the time', async () => {
    const history = createHistoryStore();
    await history.add(ADA, { id: 'a', savedAt: at(1), result });

    await history.setSummary(ADA, 'a', summary);
    await history.add(ADA, { id: 'a', savedAt: at(9), result });

    const [entry] = await history.list(ADA);
    expect(entry?.summary).toEqual(summary);
    expect(entry?.savedAt).toBe(at(1));
  });

  it('skips entries that do not match the schema', async () => {
    const history = createHistoryStore();
    await history.add(ADA, { id: 'a', savedAt: at(1), result });
    // Written by another version, or by hand in the dev tools.
    await set([ADA, 'broken'], { v: 0, text: 'old' }, createStore('voxscribe', 'history'));

    expect((await history.list(ADA)).map((entry) => entry.id)).toEqual(['a']);
  });

  it('reports the history as unavailable when there is no IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const history = createHistoryStore();

    await expect(history.list(ADA)).rejects.toBeInstanceOf(HistoryUnavailableError);
    await expect(history.add(ADA, { id: 'a', savedAt: at(1), result })).rejects.toBeInstanceOf(
      HistoryUnavailableError,
    );
  });

  it('reports the history as unavailable when the database cannot be opened', async () => {
    const history = createHistoryStore({
      openStore: () => () =>
        Promise.reject(new DOMException('Quota exceeded', 'QuotaExceededError')),
    });

    await expect(history.add(ADA, { id: 'a', savedAt: at(1), result })).rejects.toBeInstanceOf(
      HistoryUnavailableError,
    );
  });
});
