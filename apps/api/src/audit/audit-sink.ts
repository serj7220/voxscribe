import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { type AuditRecord, AuditRecordSchema } from '@voxscribe/shared';

/** Where audit records go. Every implementation validates a record before keeping it. */
export interface AuditSink {
  append(record: AuditRecord): Promise<void>;
}

/** `audit-YYYY-MM.jsonl` — one file per UTC month, so retention deletes whole files. */
export const AUDIT_FILE_PATTERN = /^audit-(\d{4}-\d{2})\.jsonl$/;

/** `2026-11-28T10:15:30.000Z` → `2026-11`. */
export const monthOf = (isoTimestamp: string) => isoTimestamp.slice(0, 7);

export const auditFileName = (month: string) => `audit-${month}.jsonl`;

/**
 * The strict schema is the privacy rule in code: a record with a file name, a transcript or an
 * IP address has no valid shape, so it is refused here instead of reaching the disk.
 */
const validate = (record: AuditRecord): AuditRecord => AuditRecordSchema.parse(record);

export interface FileAuditSinkOptions {
  /** `AUDIT_DIR`; created if missing. */
  dir: string;
}

/**
 * Appends one JSON line per record to the file of the record's month.
 *
 * Writes go through one in-process queue: two jobs finishing together can't interleave their
 * lines, and the order in the file is the order of `append` calls. A single API container
 * writes the log (ADR-0010), so no file locks are needed. The files are readable by the owner
 * only — they hold emails.
 */
export async function createFileAuditSink({ dir }: FileAuditSinkOptions): Promise<AuditSink> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  let queue: Promise<unknown> = Promise.resolve();

  return {
    append(record) {
      const write = queue.then(async () => {
        const line = `${JSON.stringify(validate(record))}\n`;
        await appendFile(path.join(dir, auditFileName(monthOf(record.ts))), line, {
          encoding: 'utf8',
          mode: 0o600,
        });
      });
      // The next write waits for this one, whether it succeeded or not.
      queue = write.catch(() => undefined);
      return write;
    },
  };
}

/** For tests: keeps the validated records in order. */
export function createMemoryAuditSink(): AuditSink & { records: AuditRecord[] } {
  const records: AuditRecord[] = [];
  return {
    records,
    // Async, so an invalid record rejects (as a file write would) instead of throwing.
    // eslint-disable-next-line @typescript-eslint/require-await -- the contract is a promise
    async append(record) {
      records.push(validate(record));
    },
  };
}
