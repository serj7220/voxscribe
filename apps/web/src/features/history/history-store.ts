import {
  type SummaryResponse,
  SummaryResponseSchema,
  type TranscribeResponse,
  TranscribeResponseSchema,
} from '@voxscribe/shared';
import { createStore, delMany, entries, get, set, type UseStore } from 'idb-keyval';
import { z } from 'zod';

/** How many results each account keeps in this browser; older ones are dropped on save. */
export const HISTORY_LIMIT = 20;

/**
 * One saved result. Everything the result page needs and nothing more: the texts, the mode and
 * languages, the length — and **never the file name** (the response doesn't carry it, and
 * nothing here adds it). Read back through the schema: a browser may hold entries written by an
 * older version, or edited by hand; anything that doesn't parse is skipped.
 */
export const HistoryEntrySchema = z.object({
  /** Bumped when the shape changes; older entries are then dropped (or migrated). */
  v: z.literal(1),
  /** The job id — unique, and the same result saved twice stays one entry. */
  id: z.string().min(1),
  /** Whose result it is: another account in the same browser doesn't see it. */
  userId: z.string().min(1),
  /** When the browser got the result (the first save). */
  savedAt: z.iso.datetime(),
  result: TranscribeResponseSchema,
  /** A summary requested with "Summarize" on top of the result. */
  summary: SummaryResponseSchema.optional(),
});
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;

/** IndexedDB is missing, blocked (some private modes) or full: history is unavailable. */
export class HistoryUnavailableError extends Error {
  override readonly name = 'HistoryUnavailableError';

  constructor(options?: ErrorOptions) {
    super('Local history is not available in this browser', options);
  }
}

export interface NewHistoryEntry {
  id: string;
  savedAt: string;
  result: TranscribeResponse;
}

export interface HistoryStore {
  /** The account's entries, newest first. */
  list(userId: string): Promise<HistoryEntry[]>;
  /**
   * Saves a finished result and drops the oldest over the limit. Saving a job that is already
   * there keeps its time and its summary.
   */
  add(userId: string, entry: NewHistoryEntry): Promise<void>;
  /** Adds a summary to an entry; nothing happens if the entry is gone. */
  setSummary(userId: string, id: string, summary: SummaryResponse): Promise<void>;
  remove(userId: string, id: string): Promise<void>;
  /** Deletes all of the account's entries (other accounts' stay). */
  clear(userId: string): Promise<void>;
}

/** Keys are `[userId, jobId]` — an IndexedDB key may be an array. */
type EntryKey = [userId: string, id: string];

const isKeyOf = (key: IDBValidKey, userId: string): key is EntryKey =>
  Array.isArray(key) && key.length === 2 && key[0] === userId && typeof key[1] === 'string';

export interface HistoryStoreOptions {
  /** Opens the object store; tests pass one in a fresh fake database. */
  openStore?: () => UseStore;
  limit?: number;
}

/**
 * The local history: IndexedDB through `idb-keyval` (a tiny promise wrapper). IndexedDB rather
 * than `localStorage`: a transcript of an hour is tens of KB and twenty of them would crowd the
 * ~5 MB `localStorage` gives a site, and `localStorage` reads and writes block the main thread.
 *
 * Every failure becomes a `HistoryUnavailableError` — the caller shows a note, the app goes on.
 */
export function createHistoryStore({
  openStore = () => createStore('voxscribe', 'history'),
  limit = HISTORY_LIMIT,
}: HistoryStoreOptions = {}): HistoryStore {
  let store: UseStore | undefined;

  /** Opened on first use, not on import: no IndexedDB → an error here, caught below. */
  const run = async <T>(work: (store: UseStore) => Promise<T>): Promise<T> => {
    try {
      if (typeof indexedDB === 'undefined') {
        throw new Error('IndexedDB is not available');
      }
      store ??= openStore();
      return await work(store);
    } catch (error) {
      throw new HistoryUnavailableError({ cause: error });
    }
  };

  const readAll = async (db: UseStore, userId: string): Promise<HistoryEntry[]> => {
    const all = await entries<IDBValidKey, unknown>(db);
    const mine: HistoryEntry[] = [];
    for (const [key, value] of all) {
      if (!isKeyOf(key, userId)) {
        continue;
      }
      const parsed = HistoryEntrySchema.safeParse(value);
      if (parsed.success && parsed.data.userId === userId && parsed.data.id === key[1]) {
        mine.push(parsed.data);
      }
    }
    return mine.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  };

  return {
    list: (userId) => run((db) => readAll(db, userId)),

    add: (userId, { id, savedAt, result }) =>
      run(async (db) => {
        const key: EntryKey = [userId, id];
        const existing = HistoryEntrySchema.safeParse(await get(key, db));
        // Saving the same job again changes nothing: it keeps its place and its summary.
        const entry: HistoryEntry = existing.success
          ? { ...existing.data, result }
          : { v: 1, id, userId, savedAt, result };
        await set(key, entry, db);
        const overflow = (await readAll(db, userId)).slice(limit);
        if (overflow.length > 0) {
          await delMany(
            overflow.map((old): EntryKey => [userId, old.id]),
            db,
          );
        }
      }),

    setSummary: (userId, id, summary) =>
      run(async (db) => {
        const key: EntryKey = [userId, id];
        const existing = HistoryEntrySchema.safeParse(await get(key, db));
        if (existing.success) {
          await set(key, { ...existing.data, summary }, db);
        }
      }),

    remove: (userId, id) =>
      run(async (db) => {
        await delMany([[userId, id] satisfies EntryKey], db);
      }),

    clear: (userId) =>
      run(async (db) => {
        const all = await entries<IDBValidKey, unknown>(db);
        const keys = all.map(([key]) => key).filter((key) => isKeyOf(key, userId));
        await delMany(keys, db);
      }),
  };
}
