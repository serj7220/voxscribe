import {
  ACCESS_REQUEST_NOTE_MAX,
  type AccessRequest,
  LowercaseEmailSchema,
} from '@voxscribe/shared';
import { z } from 'zod';

import { ensureDir, readJsonFile, writeJsonFileAtomic } from '../lib/json-file';
import { createEmailStore, type EmailStore } from './email-store';

/**
 * `access-requests.json` — the pending requests, one per email. A file of its own rather than a
 * list inside `access.json`: the M6 code reads `access.json` with a strict schema, so a new key
 * there would stop an older image from starting — a rollback must keep working.
 */
const RequestFileSchema = z.strictObject({
  v: z.literal(1),
  requests: z.array(
    z.strictObject({
      email: LowercaseEmailSchema,
      note: z.string().min(1).max(ACCESS_REQUEST_NOTE_MAX).optional(),
      requestedAt: z.iso.datetime(),
    }),
  ),
});

/** Pending access requests. A request leaves when it is approved or dismissed. */
export type AccessRequestStore = EmailStore<AccessRequest>;

export interface FileAccessRequestStoreOptions {
  /** `${DATA_DIR}/access-requests.json`; its directory is created if missing. */
  file: string;
}

/**
 * Loads the requests (missing → none yet) and keeps the file in sync. A broken file fails the
 * start-up like a broken `access.json`: it was edited by hand, and starting without it would
 * silently drop the requests in it.
 */
export async function createFileAccessRequestStore({
  file,
}: FileAccessRequestStoreOptions): Promise<AccessRequestStore> {
  await ensureDir(file);
  const initial = (await readJsonFile(file, RequestFileSchema))?.requests ?? [];
  return createEmailStore(initial, (requests) => writeJsonFileAtomic(file, { v: 1, requests }));
}

/** For tests: the same queue and rules, nothing on disk. */
export function createMemoryAccessRequestStore(
  initial: readonly AccessRequest[] = [],
): AccessRequestStore {
  return createEmailStore(initial, () => Promise.resolve());
}
