import {
  AccessAddRequestSchema,
  AccessEmailInputSchema,
  type AccessEntry,
  AccessEntrySchema,
  type AccessList,
  AccessListSchema,
  AccessRequestCreateSchema,
  type AccessRequestList,
  AccessRequestListSchema,
  type MyAccessRequest,
  MyAccessRequestSchema,
} from '@voxscribe/shared';
import { type RequestHandler, Router } from 'express';

import { jsonBody } from '../lib/json-body';
import { parseRequest } from '../lib/validation';
import { requireAdmin, requireAuth, signedInUser } from '../middleware/auth';
import type { AccessManager } from './access-manager';

export interface AccessRouterOptions {
  access: AccessManager;
  /** On `POST /api/access-requests`: a few requests a day per user. */
  accessRequestLimit?: RequestHandler;
}

const noLimit: RequestHandler = (_req, _res, next) => {
  next();
};

/**
 * The admin page's access list. Admins only; the Origin check (CSRF) runs for every
 * state-changing `/api` request before this router.
 *
 * - `GET /api/admin/access` → `AccessList`
 * - `POST /api/admin/access { email }` → `201 AccessEntry`, `200` when it was already added,
 *   `409 ACCESS_MANAGED_IN_CONFIG` for an email from the config
 * - `DELETE /api/admin/access/:email` → `204`, also when it wasn't there; `409` for the config's
 *
 * Access requests (M7): a signed-in user without access asks for it, an admin approves or
 * dismisses. The note and the email never go into the app log.
 *
 * - `GET /api/access-requests/mine` → `MyAccessRequest` (signed in)
 * - `POST /api/access-requests { note? }` → `201 MyAccessRequest`, `200` for one already
 *   pending (it is kept) or a user who has access by now (`request: null`)
 * - `GET /api/admin/access-requests` → `AccessRequestList`
 * - `POST /api/admin/access-requests/:email/approve` → `204`; `404` when no request is left
 * - `DELETE /api/admin/access-requests/:email` → `204` (dismiss), also when it wasn't there
 */
export function createAccessRouter({
  access,
  accessRequestLimit = noLimit,
}: AccessRouterOptions): Router {
  const router = Router();
  router.use(['/admin/access', '/admin/access-requests'], requireAdmin);
  router.use('/access-requests', requireAuth);

  router.get('/access-requests/mine', (req, res) => {
    const pending = access.pendingRequest(signedInUser(req).email);
    const body: MyAccessRequest = MyAccessRequestSchema.parse({
      request: pending ? { requestedAt: pending.requestedAt } : null,
    });
    res.json(body);
  });

  router.post('/access-requests', accessRequestLimit, jsonBody('2kb'), async (req, res) => {
    const { note } = parseRequest(AccessRequestCreateSchema, req.body);
    const user = signedInUser(req);
    const before = access.pendingRequest(user.email);
    const request = await access.requestAccess(user, note);
    const created = request !== undefined && before === undefined;
    req.log.info({ accessRequest: { created, withNote: note !== undefined } }, 'Access requested');
    const body: MyAccessRequest = MyAccessRequestSchema.parse({
      request: request ? { requestedAt: request.requestedAt } : null,
    });
    res.status(created ? 201 : 200).json(body);
  });

  router.get('/admin/access-requests', (_req, res) => {
    const body: AccessRequestList = AccessRequestListSchema.parse({
      requests: access.listRequests(),
    });
    res.json(body);
  });

  router.post('/admin/access-requests/:email/approve', async (req, res) => {
    const email = parseRequest(AccessEmailInputSchema, req.params.email);
    await access.approve(email, signedInUser(req));
    req.log.info({ accessRequest: { action: 'approve' } }, 'Access request closed');
    res.status(204).end();
  });

  router.delete('/admin/access-requests/:email', async (req, res) => {
    const email = parseRequest(AccessEmailInputSchema, req.params.email);
    await access.dismiss(email);
    req.log.info({ accessRequest: { action: 'dismiss' } }, 'Access request closed');
    res.status(204).end();
  });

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
