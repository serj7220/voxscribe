import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { z } from 'zod';

/**
 * Reads a small JSON state file (`DATA_DIR`): `undefined` when it doesn't exist yet. A file that
 * exists but isn't valid throws — it is only ever replaced whole, so a broken one was edited by
 * hand, and going on without it would silently drop what it holds.
 */
export async function readJsonFile<Schema extends z.ZodType>(
  file: string,
  schema: Schema,
): Promise<z.output<Schema> | undefined> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON`, { cause: error });
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new Error(`${file} does not match its format`, { cause: result.error });
  }
  return result.data;
}

/** Creates the file's directory (owner only) if it is missing. */
export async function ensureDir(file: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
}

/**
 * Writes to a temp file next to it (mode 600) and renames it over the old one — a crash
 * mid-write leaves the previous file, never half of a new one.
 */
export async function writeJsonFileAtomic(file: string, data: unknown): Promise<void> {
  const temp = path.join(path.dirname(file), `.${path.basename(file)}-${randomUUID()}.tmp`);
  try {
    await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}
