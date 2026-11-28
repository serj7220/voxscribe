import type { AccessAuditRecord } from '@voxscribe/shared';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';

import { createAuditLog } from './audit-log';
import { createMemoryAuditSink } from './audit-sink';

const record: AccessAuditRecord = {
  v: 1,
  ts: '2026-11-28T10:00:00.000Z',
  type: 'access',
  action: 'revoke',
  email: 'eve@example.com',
  byUserId: 'oidc:admin',
};

function createLogger() {
  const lines: string[] = [];
  const logger = pino({}, { write: (line: string) => lines.push(line) });
  return { logger, lines };
}

describe('createAuditLog', () => {
  it('writes in the background; flush waits for the pending records', async () => {
    const sink = createMemoryAuditSink();
    const audit = createAuditLog({ sink, logger: pino({ level: 'silent' }) });

    audit.write(record);
    await audit.flush();

    expect(sink.records).toEqual([record]);
    expect(audit.stats()).toEqual({ writeFailures: 0 });
  });

  it('never throws on a failed write: counts it and logs it without the email', async () => {
    const { logger, lines } = createLogger();
    const append = vi.fn().mockRejectedValue(new Error('ENOSPC: no space left on device'));
    const audit = createAuditLog({ sink: { append }, logger });

    expect(() => {
      audit.write(record);
    }).not.toThrow();
    await audit.flush();

    expect(audit.stats()).toEqual({ writeFailures: 1 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Failed to write an audit record');
    expect(lines[0]).toContain('ENOSPC');
    expect(lines[0]).not.toContain('eve@example.com');
  });
});
