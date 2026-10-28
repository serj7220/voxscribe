import {
  DevLoginRequestSchema,
  type MeResponse,
  MeResponseSchema,
  UserSchema,
} from '@voxscribe/shared';
import { Router } from 'express';

import { jsonBody } from '../lib/json-body';
import { parseRequest } from '../lib/validation';
import { type AccessLists, resolveAccess } from './access';
import type { Sessions } from './session';

export interface DevLoginRouterOptions {
  sessions: Sessions;
  access: AccessLists;
}

/**
 * `POST /api/auth/dev-login` — a session for any email, without a provider. Mounted only with
 * `AUTH_MODE=dev`, which the env schema refuses in production. The allowlist and admin rules
 * still apply, so "not allowed" and "admin" can be tried locally.
 */
export function createDevLoginRouter({ sessions, access }: DevLoginRouterOptions): Router {
  const router = Router();

  // JSON only here: the jobs routes read multipart with multer, nothing else needs a body parser.
  router.post('/auth/dev-login', jsonBody('1kb'), async (req, res) => {
    const { email, name } = parseRequest(DevLoginRequestSchema, req.body);
    const normalized = email.toLowerCase();
    // There is no provider subject here, so the email stands in for it — dev only.
    const user = UserSchema.parse({
      id: `dev:${normalized}`,
      provider: 'dev',
      email: normalized,
      name,
      ...resolveAccess(normalized, access),
    });

    await sessions.start(req, res, user);
    req.log.info({ userId: user.id, role: user.role, allowed: user.allowed }, 'Dev login');

    const body: MeResponse = MeResponseSchema.parse({ user });
    res.json(body);
  });

  return router;
}
