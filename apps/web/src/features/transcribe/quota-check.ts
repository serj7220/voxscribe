import type { Quota } from '@voxscribe/shared';

import { probeDuration } from '../media/probe-duration';

/**
 * The quota shown by the server is rounded down to 0.1 min (6 s); a recording within that margin
 * may still fit, so the browser leaves it to the server.
 */
const ROUNDING_MARGIN_SEC = 6;

/** Not enough minutes left today; raised in the browser, before extraction or upload. */
export class QuotaExceededError extends Error {
  override readonly name = 'QuotaExceededError';

  constructor(
    readonly remainingMin: number,
    /** The recording's length, when the browser could read it. */
    readonly durationSec: number | undefined,
  ) {
    super('Not enough minutes left today');
  }
}

/**
 * Refuses a recording that today's quota can't cover, before any work is done: extracting and
 * uploading would only end in the server's `QUOTA_EXCEEDED` — and an early 429 while a large
 * upload is still running can reach the browser as a plain network error.
 *
 * A hint, not the check that counts: the server checks again before any paid call. No quota (not
 * loaded yet) or an unlimited one → nothing to check. A length the browser can't read is
 * refused only when nothing at all is left.
 */
export async function assertQuotaCovers(file: File, quota: Quota | undefined): Promise<void> {
  const remainingMin = quota?.remainingTodayMin;
  if (remainingMin === null || remainingMin === undefined) {
    return;
  }
  const durationSec = await probeDuration(file);
  const remainingSec = remainingMin * 60;
  const tooLong =
    durationSec === undefined
      ? remainingSec <= 0
      : durationSec > remainingSec + ROUNDING_MARGIN_SEC;
  if (tooLong) {
    throw new QuotaExceededError(remainingMin, durationSec);
  }
}
