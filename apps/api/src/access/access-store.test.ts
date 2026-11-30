import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type AddedAccess, createFileAccessStore } from './access-store';

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'voxscribe-access-store-test-'));
  file = path.join(dir, 'data', 'access.json');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const added = (email: string): AddedAccess => ({
  email,
  addedAt: '2026-11-30T10:00:00.000Z',
  addedBy: 'root@example.com',
});

async function readEntries() {
  return (JSON.parse(await readFile(file, 'utf8')) as { entries: AddedAccess[] }).entries;
}

describe('createFileAccessStore', () => {
  it('starts empty without a file and creates the directory', async () => {
    const store = await createFileAccessStore({ file });

    expect(store.list()).toEqual([]);
    expect(await readdir(path.dirname(file))).toEqual([]);
  });

  it('keeps the added emails across a restart', async () => {
    const store = await createFileAccessStore({ file });
    await store.add(added('grace@example.com'));
    await store.add(added('alan@example.com'));
    await store.remove('alan@example.com');

    const restarted = await createFileAccessStore({ file });

    expect(restarted.list()).toEqual([added('grace@example.com')]);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      v: 1,
      entries: [added('grace@example.com')],
    });
  });

  it('returns the existing entry for a repeated add and leaves the file as it was', async () => {
    const store = await createFileAccessStore({ file });
    await store.add(added('grace@example.com'));
    const before = await readFile(file, 'utf8');

    const result = await store.add({ ...added('grace@example.com'), addedBy: 'other@example.com' });

    expect(result).toEqual({ entry: added('grace@example.com'), created: false });
    expect(await readFile(file, 'utf8')).toBe(before);
  });

  it('reports whether a removed email was there', async () => {
    const store = await createFileAccessStore({ file });
    await store.add(added('grace@example.com'));

    expect(await store.remove('grace@example.com')).toBe(true);
    expect(await store.remove('grace@example.com')).toBe(false);
  });

  it('keeps every one of many concurrent changes, with no temp files left', async () => {
    const store = await createFileAccessStore({ file });
    const emails = Array.from({ length: 10 }, (_, index) => `user${String(index)}@example.com`);

    await Promise.all([
      ...emails.map((email) => store.add(added(email))),
      store.remove('user3@example.com'),
    ]);

    const expected = emails.filter((email) => email !== 'user3@example.com');
    expect((await readEntries()).map(({ email }) => email)).toEqual(expected);
    expect(store.list().map(({ email }) => email)).toEqual(expected);
    expect(await readdir(path.dirname(file))).toEqual(['access.json']);
  });

  it('changes nothing in memory when the write fails', async () => {
    const store = await createFileAccessStore({ file });
    await store.add(added('grace@example.com'));
    // A directory in the file's place: the rename over it fails.
    await rm(file);
    await mkdir(file);

    await expect(store.add(added('alan@example.com'))).rejects.toThrow();
    await expect(store.remove('grace@example.com')).rejects.toThrow();

    expect(store.list()).toEqual([added('grace@example.com')]);
    // The queue goes on after a failure.
    await rm(file, { recursive: true });
    await store.add(added('alan@example.com'));
    expect((await readEntries()).map(({ email }) => email)).toEqual([
      'grace@example.com',
      'alan@example.com',
    ]);
  });

  it.each([
    ['not JSON', '{"v":1,"entries":['],
    ['another format', JSON.stringify({ v: 2, entries: [] })],
    ['an invalid email', JSON.stringify({ v: 1, entries: [added('Grace@Example.com')] })],
    [
      'an unknown key',
      JSON.stringify({ v: 1, entries: [{ ...added('a@example.com'), role: 'admin' }] }),
    ],
  ])('refuses to start with a file that is %s', async (_case, text) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);

    await expect(createFileAccessStore({ file })).rejects.toThrow(file);
  });
});
