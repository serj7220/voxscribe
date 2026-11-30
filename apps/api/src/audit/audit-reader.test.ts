import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { AccessAuditRecord } from '@voxscribe/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createAuditReader } from './audit-reader';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'voxscribe-audit-reader-test-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const access = (email: string): AccessAuditRecord => ({
  v: 1,
  ts: '2026-11-28T10:00:00.000Z',
  type: 'access',
  action: 'allow',
  email,
  byUserId: 'oidc:root',
});

const line = (record: AccessAuditRecord) => `${JSON.stringify(record)}\n`;

describe('createAuditReader', () => {
  it('reads valid records with their line numbers and counts the malformed lines', async () => {
    await writeFile(
      path.join(dir, 'audit-2026-11.jsonl'),
      [
        line(access('a@example.com')),
        '\n',
        'not json\n',
        `${JSON.stringify({ ...access('b@example.com'), fileName: 'x.mp3' })}\n`,
        line(access('c@example.com')),
      ].join(''),
    );

    const month = await createAuditReader({ dir }).readMonth('2026-11');

    expect(month).toEqual({
      month: '2026-11',
      entries: [
        { line: 1, record: access('a@example.com') },
        { line: 5, record: access('c@example.com') },
      ],
      malformedLines: 2,
    });
  });

  it('returns an empty month without a file', async () => {
    expect(await createAuditReader({ dir }).readMonth('2026-10')).toEqual({
      month: '2026-10',
      entries: [],
      malformedLines: 0,
    });
  });

  it('keeps a parsed month until its file changes', async () => {
    const file = path.join(dir, 'audit-2026-11.jsonl');
    await writeFile(file, line(access('a@example.com')));
    const reader = createAuditReader({ dir });

    const first = await reader.readMonth('2026-11');
    expect(await reader.readMonth('2026-11')).toBe(first);

    await appendFile(file, line(access('b@example.com')));
    const second = await reader.readMonth('2026-11');
    expect(second.entries.map(({ record }) => (record as AccessAuditRecord).email)).toEqual([
      'a@example.com',
      'b@example.com',
    ]);
  });

  it('lists the months with a file, newest first', async () => {
    for (const name of ['audit-2026-10.jsonl', 'audit-2026-12.jsonl', 'audit-2025-12.jsonl']) {
      await writeFile(path.join(dir, name), '');
    }
    await writeFile(path.join(dir, 'access.json'), '{}');
    await writeFile(path.join(dir, 'audit-2026-11.jsonl.tmp'), '');

    expect(await createAuditReader({ dir }).months()).toEqual(['2026-12', '2026-10', '2025-12']);
  });

  it('lists no months without the directory', async () => {
    expect(await createAuditReader({ dir: path.join(dir, 'missing') }).months()).toEqual([]);
  });
});
