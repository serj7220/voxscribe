import { type ConfigResponse, ConfigResponseSchema } from '@voxscribe/shared';
import { Router } from 'express';

export interface ConfigRouterOptions {
  /** `MAX_MEDIA_DURATION_SEC`: what `prepareAudio` enforces. */
  maxMediaDurationSec: number;
}

/**
 * `GET /api/config` — the limits the browser must apply before extracting or uploading, read from
 * the server instead of being built into the bundle, so a server-side change needs no new build.
 * Public: the login page may need it too, and nothing in it is secret.
 */
export function createConfigRouter({ maxMediaDurationSec }: ConfigRouterOptions): Router {
  const router = Router();
  const body: ConfigResponse = ConfigResponseSchema.parse({ maxMediaDurationSec });

  router.get('/config', (_req, res) => {
    res.json(body);
  });

  return router;
}
