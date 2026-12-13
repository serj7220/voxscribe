import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createFileAccessRequestStore } from './request-store';

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'voxscribe-request-store-test-'));
  file = path.join(dir, 'access-requests.json');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const eve = { email: 'eve@example.com', note: 'Hello.', requestedAt: '2026-12-13T10:00:00.000Z' };

describe('file access request store', () => {
  it('keeps the requests across restarts, in a file of its own', async () => {
    const store = await createFileAccessRequestStore({ file });
    await store.add(eve);

    const reopened = await createFileAccessRequestStore({ file });

    expect(reopened.list()).toEqual([eve]);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ v: 1, requests: [eve] });
    // `access.json` is not touched: an older image (rollback) still reads it.
    expect(await readdir(dir)).toEqual(['access-requests.json']);
  });

  it('starts empty without a file and removes requests', async () => {
    const store = await createFileAccessRequestStore({ file });
    expect(store.list()).toEqual([]);

    await store.add(eve);
    expect(await store.remove('eve@example.com')).toBe(true);

    expect((await createFileAccessRequestStore({ file })).list()).toEqual([]);
  });

  it('refuses to start on a broken file', async () => {
    await writeFile(file, '{"v":1,"requests":[{"email":"Eve@Example.com"}]}');

    await expect(createFileAccessRequestStore({ file })).rejects.toThrow(
      /does not match its format/,
    );
  });
});
