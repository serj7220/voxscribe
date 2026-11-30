import {
  AccessAddRequestSchema,
  AccessEmailInputSchema,
  type AccessEntry,
  AccessEntrySchema,
  type AccessList,
  AccessListSchema,
} from '@voxscribe/shared';
import { Router } from 'express';

import { jsonBody } from '../lib/json-body';
import { parseRequest } from '../lib/validation';
import { requireAdmin, signedInUser } from '../middleware/auth';
import type { AccessManager } from './access-manager';

export interface AccessRouterOptions {
  access: AccessManager;
}

/**
 * The admin page's access list. Admins only; the Origin check (CSRF) runs for every
 * state-changing `/api` request before this router.
 *
 * - `GET /api/admin/access` → `AccessList`
 * - `POST /api/admin/access { email }` → `201 AccessEntry`, `200` when it was already added,
 *   `409 ACCESS_MANAGED_IN_CONFIG` for an email from the config
 * - `DELETE /api/admin/access/:email` → `204`, also when it wasn't there; `409` for the config's
 */
export function createAccessRouter({ access }: AccessRouterOptions): Router {
  const router = Router();
  router.use('/admin/access', requireAdmin);

  router.get('/admin/access', (_req, res) => {
    const body: AccessList = AccessListSchema.parse(access.list());
    res.json(body);
  });

  router.post('/admin/access', jsonBody('1kb'), async (req, res) => {
    const { email } = parseRequest(AccessAddRequestSchema, req.body);
    const { entry, created } = await access.allow(email, signedInUser(req));
    // Never the email in the app log — the audit log has it.
    req.log.info({ access: { action: 'allow', created } }, 'Access changed');
    const body: AccessEntry = AccessEntrySchema.parse(entry);
    res.status(created ? 201 : 200).json(body);
  });

  router.delete('/admin/access/:email', async (req, res) => {
    const email = parseRequest(AccessEmailInputSchema, req.params.email);
    await access.revoke(email, signedInUser(req));
    req.log.info({ access: { action: 'revoke' } }, 'Access changed');
    res.status(204).end();
  });

  return router;
}
