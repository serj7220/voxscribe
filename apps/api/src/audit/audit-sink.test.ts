import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { AccessAuditRecord, AuditRecord } from '@voxscribe/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createFileAuditSink, createMemoryAuditSink } from './audit-sink';

let baseDir: string;

beforeEach(async () => {
  baseDir = await mkdtemp(path.join(tmpdir(), 'voxscribe-audit-test-'));
});

afterEach(async () => {
  await rm(baseDir, { recursive: true, force: true });
});

const access = (email: string, ts = '2026-11-28T10:00:00.000Z'): AccessAuditRecord => ({
  v: 1,
  ts,
  type: 'access',
  action: 'allow',
  email,
  byUserId: 'oidc:admin',
});

async function readLines(dir: string, name: string): Promise<AuditRecord[]> {
  const text = await readFile(path.join(dir, name), 'utf8');
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as AuditRecord);
}

describe('createFileAuditSink', () => {
  it('creates the directory and appends one JSON line per record', async () => {
    const dir = path.join(baseDir, 'data', 'audit');
    const sink = await createFileAuditSink({ dir });

    await sink.append(access('a@example.com'));
    await sink.append(access('b@example.com'));

    expect(await readLines(dir, 'audit-2026-11.jsonl')).toEqual([
      access('a@example.com'),
      access('b@example.com'),
    ]);
  });

  it('keeps the order of concurrent appends, one whole line each', async () => {
    const sink = await createFileAuditSink({ dir: baseDir });
    const emails = Array.from({ length: 50 }, (_, index) => `user${String(index)}@example.com`);

    await Promise.all(emails.map((email) => sink.append(access(email))));

    const lines = await readLines(baseDir, 'audit-2026-11.jsonl');
    expect(lines.map((record) => (record as AccessAuditRecord).email)).toEqual(emails);
  });

  it('writes each record to the file of its own UTC month', async () => {
    const sink = await createFileAuditSink({ dir: baseDir });

    await sink.append(access('late@example.com', '2026-11-30T23:59:59.999Z'));
    await sink.append(access('early@example.com', '2026-12-01T00:00:00.000Z'));

    expect((await readdir(baseDir)).sort()).toEqual(['audit-2026-11.jsonl', 'audit-2026-12.jsonl']);
    expect(await readLines(baseDir, 'audit-2026-12.jsonl')).toEqual([
      access('early@example.com', '2026-12-01T00:00:00.000Z'),
    ]);
  });

  it('refuses a record outside the schema and keeps writing the next ones', async () => {
    const sink = await createFileAuditSink({ dir: baseDir });
    const withFileName = { ...access('a@example.com'), fileName: 'secret meeting.mp4' };

    await expect(sink.append(withFileName as AuditRecord)).rejects.toThrow();
    await sink.append(access('b@example.com'));

    const text = await readFile(path.join(baseDir, 'audit-2026-11.jsonl'), 'utf8');
    expect(text).not.toContain('secret meeting');
    expect(await readLines(baseDir, 'audit-2026-11.jsonl')).toEqual([access('b@example.com')]);
  });
});

describe('createMemoryAuditSink', () => {
  it('keeps valid records and rejects invalid ones like the file sink', async () => {
    const sink = createMemoryAuditSink();

    await sink.append(access('a@example.com'));
    await expect(
      sink.append({ ...access('b@example.com'), ip: '203.0.113.7' } as AuditRecord),
    ).rejects.toThrow();

    expect(sink.records).toEqual([access('a@example.com')]);
  });
});
