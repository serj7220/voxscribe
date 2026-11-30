import { type FileHandle, open, readdir } from 'node:fs/promises';
import path from 'node:path';

import { type AuditRecord, AuditRecordSchema } from '@voxscribe/shared';

import { AUDIT_FILE_PATTERN, auditFileName } from './audit-sink';

/** A record and its line in the month's file (1-based) — a stable position: the file only grows. */
export interface AuditEntry {
  line: number;
  record: AuditRecord;
}

export interface AuditMonth {
  /** `YYYY-MM`. */
  month: string;
  /** In file order — the order they were written. */
  entries: readonly AuditEntry[];
  /** Lines that aren't a valid record: skipped, counted, never shown. */
  malformedLines: number;
}

export interface AuditReader {
  /** A month without a file is empty. Any other read error is thrown. */
  readMonth(month: string): Promise<AuditMonth>;
  /** The months that have a file, newest first. */
  months(): Promise<string[]>;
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

export interface AuditReaderOptions {
  /** `AUDIT_DIR`. */
  dir: string;
}

/**
 * Reads the monthly JSONL files as streams, line by line, validating every line with the shared
 * schema. A parsed month is cached until its file changes (size or modification time): the
 * admin page asks for the same month several times per view, and an append-only file that kept
 * its size hasn't changed. One file per month and a line per job keep a month small.
 */
export function createAuditReader({ dir }: AuditReaderOptions): AuditReader {
  const cache = new Map<string, { size: number; mtimeMs: number; data: AuditMonth }>();

  return {
    async readMonth(month) {
      const handle = await openIfExists(path.join(dir, auditFileName(month)));
      if (!handle) {
        cache.delete(month);
        return { month, entries: [], malformedLines: 0 };
      }
      try {
        const { size, mtimeMs } = await handle.stat();
        const cached = cache.get(month);
        if (cached?.size === size && cached.mtimeMs === mtimeMs) {
          return cached.data;
        }

        const entries: AuditEntry[] = [];
        let malformedLines = 0;
        let line = 0;
        for await (const text of handle.readLines({ encoding: 'utf8', autoClose: false })) {
          line++;
          if (text.trim() === '') {
            continue;
          }
          const record = parseLine(text);
          if (record) {
            entries.push({ line, record });
          } else {
            malformedLines++;
          }
        }
        const data = { month, entries, malformedLines };
        cache.set(month, { size, mtimeMs, data });
        return data;
      } finally {
        await handle.close();
      }
    },

    async months() {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return [];
        }
        throw error;
      }
      return names
        .map((name) => AUDIT_FILE_PATTERN.exec(name)?.[1])
        .filter((month) => month !== undefined)
        .sort()
        .reverse();
    },
  };
}
