import { z } from 'zod';

/** Response of `GET /api/health`. */
export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  /** API version, taken from its package.json. */
  version: z.string().min(1),
  /**
   * Git commit the running image was built from (`GIT_SHA` build arg) — tells which deploy is
   * live. `null` outside an image (local `pnpm dev`, tests).
   */
  commit: z.string().min(1).nullable(),
  uptimeSec: z.number().nonnegative(),
  /** Server time as an ISO 8601 UTC string, e.g. `2026-10-07T12:00:00.000Z`. */
  timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;
