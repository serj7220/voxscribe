import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { pruneAuditFiles } from './retention';

let dir: string;
const logger = pino({ level: 'silent' });
const NOW = () => Date.parse('2026-11-28T12:00:00.000Z');

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'voxscribe-retention-test-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function createFiles(names: string[]) {
  await Promise.all(names.map((name) => writeFile(path.join(dir, name), '')));
}

describe('pruneAuditFiles', () => {
  it('deletes the months that ended more than the retention period ago', async () => {
    await createFiles([
      'audit-2025-09.jsonl',
      'audit-2025-10.jsonl',
      'audit-2025-11.jsonl',
      'audit-2026-06.jsonl',
      'audit-2026-11.jsonl',
    ]);

    const deleted = await pruneAuditFiles({ dir, retentionMonths: 12, logger, now: NOW });

    expect(deleted.sort()).toEqual(['audit-2025-09.jsonl', 'audit-2025-10.jsonl']);
    expect((await readdir(dir)).sort()).toEqual([
      'audit-2025-11.jsonl',
      'audit-2026-06.jsonl',
      'audit-2026-11.jsonl',
    ]);
  });

  it('counts across the year boundary', async () => {
    await createFiles(['audit-2026-09.jsonl', 'audit-2026-10.jsonl']);

    const deleted = await pruneAuditFiles({
      dir,
      retentionMonths: 3,
      logger,
      now: () => Date.parse('2027-01-15T00:00:00.000Z'),
    });

    expect(deleted).toEqual(['audit-2026-09.jsonl']);
  });

  it('leaves files that are not audit files alone', async () => {
    await createFiles(['access.json', 'audit-2020-01.jsonl.bak', 'notes-2020-01.jsonl']);

    expect(await pruneAuditFiles({ dir, retentionMonths: 1, logger, now: NOW })).toEqual([]);
    expect(await readdir(dir)).toHaveLength(3);
  });

  it('does nothing when the directory does not exist yet', async () => {
    const missing = path.join(dir, 'missing');
    expect(await pruneAuditFiles({ dir: missing, retentionMonths: 1, logger, now: NOW })).toEqual(
      [],
    );
  });
});
