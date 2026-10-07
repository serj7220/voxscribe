import { HealthResponseSchema } from '@voxscribe/shared';
import { Router } from 'express';

export interface HealthRouterOptions {
  version: string;
}

export function createHealthRouter({ version }: HealthRouterOptions): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    // Types alone don't check value constraints (ISO timestamp, non-negative uptime), so the body
    // is validated against the shared contract before it leaves the server.
    const body = HealthResponseSchema.parse({
      status: 'ok',
      version,
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
    res.json(body);
  });

  return router;
}
