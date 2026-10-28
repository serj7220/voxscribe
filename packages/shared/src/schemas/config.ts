import { z } from 'zod';

import { MAX_MEDIA_DURATION_SEC } from '../constants/media';

/**
 * Response of `GET /api/config`: the limits this server enforces, so the browser checks the same
 * ones before extracting or uploading anything. Public — nothing in it is secret.
 */
export const ConfigResponseSchema = z.object({
  /** Longest recording accepted, in seconds; never above `MAX_MEDIA_DURATION_SEC`. */
  maxMediaDurationSec: z.number().int().positive().max(MAX_MEDIA_DURATION_SEC),
});

export type ConfigResponse = z.infer<typeof ConfigResponseSchema>;
