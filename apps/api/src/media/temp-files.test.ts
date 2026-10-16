import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTempDir, withTempDir } from './temp-files';

// Wrap the real `rm` so one test can make the cleanup fail; the others use the real one.
vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof fs>();
  return { ...original, rm: vi.fn(original.rm) };
});

const exists = (target: string) =>
  fs.access(target).then(
    () => true,
    () => false,
  );

describe('temp files', () => {
  let baseDir: string;

  beforeEach(async () => {
    baseDir = await fs.mkdtemp(path.join(tmpdir(), 'voxscribe-test-'));
  });

  afterEach(async () => {
    await fs.rm(baseDir, { recursive: true, force: true });
  });

  it('creates a unique directory under <baseDir>/voxscribe', async () => {
    const first = await createTempDir({ baseDir });
    const second = await createTempDir({ baseDir });

    expect(path.dirname(first)).toBe(path.join(baseDir, 'voxscribe'));
    expect(first).not.toBe(second);
    expect(await exists(first)).toBe(true);
  });

  it('removes the directory with its files after success', async () => {
    let dir = '';

    const result = await withTempDir(
      async (tempDir) => {
        dir = tempDir;
        await fs.writeFile(path.join(tempDir, 'audio.mp3'), 'x');
        return 'done';
      },
      { baseDir },
    );

    expect(result).toBe('done');
    expect(await exists(dir)).toBe(false);
  });

  it('removes the directory and rethrows when the callback fails', async () => {
    let dir = '';
    const failure = new Error('ffmpeg failed');

    await expect(
      withTempDir(
        async (tempDir) => {
          dir = tempDir;
          await fs.writeFile(path.join(tempDir, 'input'), 'x');
          throw failure;
        },
        { baseDir },
      ),
    ).rejects.toBe(failure);
    expect(await exists(dir)).toBe(false);
  });

  it('reports a cleanup failure instead of replacing the original error', async () => {
    const cleanupFailure = Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    vi.mocked(fs.rm).mockRejectedValueOnce(cleanupFailure);
    const onCleanupError = vi.fn();
    const failure = new Error('ffmpeg failed');

    await expect(
      withTempDir(() => Promise.reject(failure), { baseDir, onCleanupError }),
    ).rejects.toBe(failure);
    expect(onCleanupError).toHaveBeenCalledWith(cleanupFailure, expect.any(String));
  });
});
