import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';

import type { Logger } from 'pino';

import { AUDIT_FILE_PATTERN } from './audit-sink';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Months since year 0: `2026-11` and `2025-11` are 12 apart. */
const monthIndex = (month: string) => {
  const [year, monthOfYear] = month.split('-').map(Number);
  return (year ?? 0) * 12 + (monthOfYear ?? 1) - 1;
};

export interface RetentionOptions {
  dir: string;
  /** `AUDIT_RETENTION_MONTHS`. */
  retentionMonths: number;
  logger: Logger;
  now?: () => number;
}

/**
 * Deletes the audit files of months that ended more than `retentionMonths` ago. A whole month
 * goes at once, so a record is kept for at least `retentionMonths` and at most one month more:
 * with 12, in November 2026 the files from November 2025 on stay and October 2025 goes.
 * Only files named like ours are touched. Returns the deleted file names.
 */
export async function pruneAuditFiles({
  dir,
  retentionMonths,
  logger,
  now = Date.now,
}: RetentionOptions): Promise<string[]> {
  const current = monthIndex(new Date(now()).toISOString().slice(0, 7));
  const names = await readdir(dir).catch((error: unknown) => {
    // Nothing written yet: nothing to delete.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  });

  const expired = names.filter((name) => {
    const month = AUDIT_FILE_PATTERN.exec(name)?.[1];
    return month !== undefined && monthIndex(month) < current - retentionMonths;
  });
  for (const name of expired) {
    await rm(path.join(dir, name));
  }
  if (expired.length > 0) {
    logger.info({ files: expired, retentionMonths }, 'Deleted expired audit files');
  }
  return expired;
}

/** Prunes now and then once a day; returns the function that stops it (shutdown, tests). */
export function scheduleAuditRetention(options: RetentionOptions): () => void {
  const run = () => {
    pruneAuditFiles(options).catch((error: unknown) => {
      options.logger.error({ err: error }, 'Failed to delete expired audit files');
    });
  };
  run();
  const timer = setInterval(run, DAY_MS);
  // The timer alone must not keep the process alive.
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
