import { z } from 'zod';

import { MAX_AUDIT_RETENTION_MONTHS } from '../constants/audit';
import { MAX_MEDIA_DURATION_SEC } from '../constants/media';

/**
 * Response of `GET /api/config`: the limits this server enforces, so the browser checks the same
 * ones before extracting or uploading anything, and the facts the privacy page states. Public —
 * nothing in it is secret.
 */
export const ConfigResponseSchema = z.object({
  /** Longest recording accepted, in seconds; never above `MAX_MEDIA_DURATION_SEC`. */
  maxMediaDurationSec: z.number().int().positive().max(MAX_MEDIA_DURATION_SEC),
  /** `AUDIT_RETENTION_MONTHS`: how many months the audit log is kept after a month ends. */
  auditRetentionMonths: z.number().int().positive().max(MAX_AUDIT_RETENTION_MONTHS),
});

export type ConfigResponse = z.infer<typeof ConfigResponseSchema>;
