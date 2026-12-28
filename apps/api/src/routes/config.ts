import { type ConfigResponse, ConfigResponseSchema } from '@voxscribe/shared';
import { Router } from 'express';

export interface ConfigRouterOptions {
  /** `MAX_MEDIA_DURATION_SEC`: what `prepareAudio` enforces. */
  maxMediaDurationSec: number;
  /** `AUDIT_RETENTION_MONTHS`: what the retention job enforces. */
  auditRetentionMonths: number;
}

/**
 * `GET /api/config` — the limits the browser must apply before extracting or uploading, and the
 * facts the privacy page states, read from the server instead of being built into the bundle, so a
 * server-side change needs no new build. Public: the login and privacy pages need it too, and
 * nothing in it is secret.
 */
export function createConfigRouter({
  maxMediaDurationSec,
  auditRetentionMonths,
}: ConfigRouterOptions): Router {
  const router = Router();
  const body: ConfigResponse = ConfigResponseSchema.parse({
    maxMediaDurationSec,
    auditRetentionMonths,
  });

  router.get('/config', (_req, res) => {
    res.json(body);
  });

  return router;
}
