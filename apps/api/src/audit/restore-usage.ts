import { type FileHandle, open } from 'node:fs/promises';
import path from 'node:path';

import { type AuditRecord, AuditRecordSchema } from '@voxscribe/shared';
import type { Logger } from 'pino';

import { type QuotaSeed, utcDay } from '../budget/quota';
import { auditFileName, monthOf } from './audit-sink';

export interface RestoreQuotaUsageOptions {
  /** `AUDIT_DIR`. */
  dir: string;
  logger: Logger;
  now?: () => number;
}

export interface RestoredQuotaUsage {
  seed: QuotaSeed;
  /** Lines that weren't a valid record — skipped; shown on the admin page. */
  malformedLines: number;
}

/** A valid record, or `undefined` for a line that isn't one. */
function parseLine(line: string): AuditRecord | undefined {
  try {
    const result = AuditRecordSchema.safeParse(JSON.parse(line));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}

/** The file of this month, or `undefined` when nothing was written this month yet. */
async function openIfExists(file: string): Promise<FileHandle | undefined> {
  try {
    return await open(file, 'r');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

/**
 * Today's quota usage, rebuilt from the `job` records on start: the minutes each email was
 * charged today — by the UTC day of `billedAt` (when the quota reserved them), not of `ts`
 * (when the job ended), so a job across midnight counts for the day the tracker charged it to.
 *
 * Only this month's file is read: a record is filed by its `ts`, which is never earlier than its
 * `billedAt`, so a record charged today can't be in an earlier file.
 *
 * The file is read as a stream, line by line. A line that isn't a valid record (a write cut off
 * by a crash, a hand edit) is skipped and counted, never logged — it may hold an email. A missing
 * file means nothing was charged this month; any other read error is thrown: a server that
 * can't see today's usage would hand everyone their full quota again.
 *
 * Known gap: a job whose record was never written (a failed write, a process killed before the
 * job ended) isn't restored. A deploy drains the jobs and flushes their records first.
 */
export async function restoreQuotaUsage({
  dir,
  logger,
  now = Date.now,
}: RestoreQuotaUsageOptions): Promise<RestoredQuotaUsage> {
  const day = utcDay(now());
  const perUserSec = new Map<string, number>();
  let malformedLines = 0;

  const handle = await openIfExists(path.join(dir, auditFileName(monthOf(day))));
  if (handle) {
    try {
      for await (const line of handle.readLines({ encoding: 'utf8' })) {
        if (line.trim() === '') {
          continue;
        }
        const record = parseLine(line);
        if (!record) {
          malformedLines++;
          continue;
        }
        // The schema ties `billedAt` to kept minutes: a refunded job has neither.
        if (record.type !== 'job' || record.billedAt === undefined) {
          continue;
        }
        if (utcDay(Date.parse(record.billedAt)) === day) {
          perUserSec.set(record.email, (perUserSec.get(record.email) ?? 0) + record.billedMin * 60);
        }
      }
    } finally {
      await handle.close();
    }
  }

  let totalSec = 0;
  for (const sec of perUserSec.values()) {
    totalSec += sec;
  }
  const quota = { day, users: perUserSec.size, minutes: Math.round(totalSec / 6) / 10 };
  if (malformedLines > 0) {
    logger.warn(
      { quota, audit: { malformedLines } },
      'Restored the quota usage; skipped malformed audit log lines',
    );
  } else {
    logger.info({ quota }, 'Restored the quota usage from the audit log');
  }

  return { seed: { day, perUserSec }, malformedLines };
}
