import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { LowercaseEmailSchema } from '@voxscribe/shared';
import { z } from 'zod';

/** An email allowed on the admin page. */
export interface AddedAccess {
  email: string;
  addedAt: string;
  /** The admin's email. */
  addedBy: string;
}

/**
 * `access.json` — internal to the API (the web sees `AccessList`), versioned like the audit log
 * so a later format can be told apart.
 */
const AccessFileSchema = z.strictObject({
  v: z.literal(1),
  entries: z.array(
    z.strictObject({
      email: LowercaseEmailSchema,
      addedAt: z.iso.datetime(),
      addedBy: LowercaseEmailSchema,
    }),
  ),
});

/**
 * The emails added on the admin page. Reads are synchronous — `loadUser` asks on every request;
 * changes resolve once they are on disk, and only then become visible.
 */
export interface AccessStore {
  list(): readonly AddedAccess[];
  get(email: string): AddedAccess | undefined;
  /** The existing entry when the email is already there (`created: false`), else the new one. */
  add(entry: AddedAccess): Promise<{ entry: AddedAccess; created: boolean }>;
  /** `false` when the email wasn't there. */
  remove(email: string): Promise<boolean>;
}

type Persist = (entries: readonly AddedAccess[]) => Promise<void>;

/** The next state (absent: nothing to change) and what the caller gets back. */
type Change<T> = (current: ReadonlyMap<string, AddedAccess>) => {
  next?: Map<string, AddedAccess>;
  result: T;
};

/**
 * Changes go through one queue, each computed from the state the previous one left: two admins
 * adding at once both end up in the file. A change is written first and applied in memory
 * after, so a failed write leaves both as they were.
 */
function createStore(initial: readonly AddedAccess[], persist: Persist): AccessStore {
  let entries = new Map(initial.map((entry) => [entry.email, entry]));
  let queue: Promise<unknown> = Promise.resolve();

  const change = <T>(apply: Change<T>): Promise<T> => {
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
      return change<{ entry: AddedAccess; created: boolean }>((current) => {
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

export interface FileAccessStoreOptions {
  /** `${DATA_DIR}/access.json`; its directory is created if missing. */
  file: string;
}

/**
 * Loads `access.json` (missing → nobody added yet) and keeps it in sync. A file that exists but
 * isn't valid throws: it is only ever replaced whole, so a broken one was edited by hand, and
 * starting without it would silently lock out everyone it lists.
 *
 * Each write goes to a temp file next to it and is renamed over the old one — a crash mid-write
 * leaves the previous file, never half of a new one.
 */
export async function createFileAccessStore({
  file,
}: FileAccessStoreOptions): Promise<AccessStore> {
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true, mode: 0o700 });

  let text: string | undefined;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
  const initial = text === undefined ? [] : parseAccessFile(text, file);

  return createStore(initial, async (entries) => {
    const temp = path.join(dir, `.access-${randomUUID()}.tmp`);
    try {
      await writeFile(temp, `${JSON.stringify({ v: 1, entries }, null, 2)}\n`, {
        encoding: 'utf8',
        mode: 0o600,
      });
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
  });
}

function parseAccessFile(text: string, file: string): AddedAccess[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON`, { cause: error });
  }
  const result = AccessFileSchema.safeParse(json);
  if (!result.success) {
    throw new Error(`${file} does not match the access file format`, { cause: result.error });
  }
  return result.data.entries;
}

/** For tests: the same queue and rules, nothing on disk. */
export function createMemoryAccessStore(initial: readonly AddedAccess[] = []): AccessStore {
  return createStore(initial, () => Promise.resolve());
}
