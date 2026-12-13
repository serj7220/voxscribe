/** A record kept per email (lowercase) — an added email, a pending request. */
export interface EmailRecord {
  email: string;
}

/**
 * Records keyed by email, kept in memory and in a file. Reads are synchronous — `loadUser` asks
 * on every request; changes resolve once they are on disk, and only then become visible.
 */
export interface EmailStore<Entry extends EmailRecord> {
  list(): readonly Entry[];
  get(email: string): Entry | undefined;
  /** The existing record when the email is already there (`created: false`), else the new one. */
  add(entry: Entry): Promise<{ entry: Entry; created: boolean }>;
  /** `false` when the email wasn't there. */
  remove(email: string): Promise<boolean>;
}

export type Persist<Entry> = (entries: readonly Entry[]) => Promise<void>;

/** The next state (absent: nothing to change) and what the caller gets back. */
type Change<Entry, T> = (current: ReadonlyMap<string, Entry>) => {
  next?: Map<string, Entry>;
  result: T;
};

/**
 * Changes go through one queue, each computed from the state the previous one left: two admins
 * adding at once both end up in the file. A change is written first and applied in memory
 * after, so a failed write leaves both as they were.
 */
export function createEmailStore<Entry extends EmailRecord>(
  initial: readonly Entry[],
  persist: Persist<Entry>,
): EmailStore<Entry> {
  let entries = new Map(initial.map((entry) => [entry.email, entry]));
  let queue: Promise<unknown> = Promise.resolve();

  const change = <T>(apply: Change<Entry, T>): Promise<T> => {
    const run = queue.then(async () => {
      const { next, result } = apply(entries);
      if (next) {
        await persist([...next.values()]);
        entries = next;
      }
      return result;
    });
    queue = run.catch(() => undefined);
    return run;
  };

  return {
    list: () => [...entries.values()],
    get: (email) => entries.get(email),

    add(entry) {
      return change<{ entry: Entry; created: boolean }>((current) => {
        const existing = current.get(entry.email);
        if (existing) {
          return { result: { entry: existing, created: false } };
        }
        return {
          next: new Map(current).set(entry.email, entry),
          result: { entry, created: true },
        };
      });
    },

    remove(email) {
      return change<boolean>((current) => {
        if (!current.has(email)) {
          return { result: false };
        }
        const next = new Map(current);
        next.delete(email);
        return { next, result: true };
      });
    },
  };
}
