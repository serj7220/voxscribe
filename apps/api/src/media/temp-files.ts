import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface TempDirOptions {
  /** Parent directory; `TEMP_DIR` from env, the OS temp dir by default. */
  baseDir?: string;
}

/** Creates `<baseDir>/voxscribe/<uuid>` — one directory per job, nothing shared between jobs. */
export async function createTempDir({ baseDir = tmpdir() }: TempDirOptions = {}): Promise<string> {
  const dir = path.join(baseDir, 'voxscribe', randomUUID());
  await mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Removes a temp dir with everything in it. Retries because on Windows a file stays locked for
 * a moment after the process that held it (ffmpeg) has exited.
 */
export async function removeTempDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}

export interface WithTempDirOptions extends TempDirOptions {
  /**
   * Called if the directory can't be removed. A cleanup failure is reported here instead of
   * being thrown, so it never replaces the result or the original error of `fn`.
   */
  onCleanupError?: (error: unknown, dir: string) => void;
}

/** Runs `fn` with a fresh temp dir and removes the dir afterwards — on success, error and abort. */
export async function withTempDir<T>(
  fn: (dir: string) => Promise<T>,
  { onCleanupError, ...options }: WithTempDirOptions = {},
): Promise<T> {
  const dir = await createTempDir(options);
  try {
    return await fn(dir);
  } finally {
    try {
      await removeTempDir(dir);
    } catch (error) {
      onCleanupError?.(error, dir);
    }
  }
}
