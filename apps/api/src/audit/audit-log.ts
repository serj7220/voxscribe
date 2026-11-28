import type { AuditRecord } from '@voxscribe/shared';
import type { Logger } from 'pino';

import type { AuditSink } from './audit-sink';

export interface AuditLog {
  /**
   * Writes the record in the background. Never throws and never delays the caller: a job's
   * result must reach the user even when the audit log can't be written (see `writeFailures`).
   */
  write(record: AuditRecord): void;
  /** Resolves when every record written so far has been written or has failed (shutdown). */
  flush(): Promise<void>;
  /** Since the server started — shown on the admin page. */
  stats(): { writeFailures: number };
}

export interface AuditLogOptions {
  sink: AuditSink;
  logger: Logger;
}

/**
 * The trade-off: a job is not failed because its audit record couldn't be written — the user
 * has been charged by the provider either way, and refusing the result wouldn't undo that.
 * The cost is a gap in the log (the quota restored on start misses that job). Each failure is
 * logged at `error` and counted, so a full disk or a broken volume shows up on the admin page
 * and in the app log instead of passing silently.
 */
export function createAuditLog({ sink, logger }: AuditLogOptions): AuditLog {
  const pending = new Set<Promise<void>>();
  let writeFailures = 0;

  return {
    write(record) {
      const write = sink
        .append(record)
        .catch((error: unknown) => {
          writeFailures++;
          // Never the record: it holds an email. The type and the job say what is missing.
          logger.error(
            {
              err: error,
              audit: { type: record.type, ...('jobId' in record && { jobId: record.jobId }) },
            },
            'Failed to write an audit record',
          );
        })
        .finally(() => {
          pending.delete(write);
        });
      pending.add(write);
    },

    async flush() {
      await Promise.all(pending);
    },

    stats() {
      return { writeFailures };
    },
  };
}
