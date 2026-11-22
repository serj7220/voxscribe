import { HealthResponseSchema } from '@voxscribe/shared';
import { Router } from 'express';

export interface HealthRouterOptions {
  version: string;
  /** Git commit of the running image (`GIT_SHA`); unset outside an image. */
  commit?: string | undefined;
}

export function createHealthRouter({ version, commit }: HealthRouterOptions): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    // Types alone don't check value constraints (ISO timestamp, non-negative uptime), so the body
    // is validated against the shared contract before it leaves the server.
    const body = HealthResponseSchema.parse({
      status: 'ok',
      version,
      commit: commit ?? null,
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
    res.json(body);
  });

  return router;
}
