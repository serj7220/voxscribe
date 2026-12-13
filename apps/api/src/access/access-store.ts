import { LowercaseEmailSchema } from '@voxscribe/shared';
import { z } from 'zod';

import { ensureDir, readJsonFile, writeJsonFileAtomic } from '../lib/json-file';
import { createEmailStore, type EmailStore } from './email-store';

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

/** The emails added on the admin page. */
export type AccessStore = EmailStore<AddedAccess>;

export interface FileAccessStoreOptions {
  /** `${DATA_DIR}/access.json`; its directory is created if missing. */
  file: string;
}

/**
 * Loads `access.json` (missing → nobody added yet) and keeps it in sync. A file that exists but
 * isn't valid throws: starting without it would silently lock out everyone it lists. Writes are
 * atomic (`lib/json-file.ts`).
 */
export async function createFileAccessStore({
  file,
}: FileAccessStoreOptions): Promise<AccessStore> {
  await ensureDir(file);
  const initial = (await readJsonFile(file, AccessFileSchema))?.entries ?? [];
  return createEmailStore(initial, (entries) => writeJsonFileAtomic(file, { v: 1, entries }));
}

/** For tests: the same queue and rules, nothing on disk. */
export function createMemoryAccessStore(initial: readonly AddedAccess[] = []): AccessStore {
  return createEmailStore(initial, () => Promise.resolve());
}
