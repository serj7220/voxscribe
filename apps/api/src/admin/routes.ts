import {
  type AdminJobsPage,
  AdminJobsPageSchema,
  AdminJobsQuerySchema,
  type AdminSummary,
  AdminSummarySchema,
  AdminUsersQuerySchema,
  type AdminUsersResponse,
  AdminUsersResponseSchema,
} from '@voxscribe/shared';
import { Router } from 'express';

import { parseRequest } from '../lib/validation';
import { requireAdmin } from '../middleware/auth';
import type { AdminStats } from './admin-stats';

export interface AdminRouterOptions {
  stats: AdminStats;
}

/**
 * The admin page's read side. Every `/api/admin/*` path is behind `requireAdmin`, unknown ones
 * included: a 404 there would tell a non-admin which admin paths exist.
 *
 * - `GET /api/admin/summary` → `AdminSummary`
 * - `GET /api/admin/users?month=YYYY-MM` → `AdminUsersResponse`
 * - `GET /api/admin/jobs?from=&to=&email=&status=&cursor=&limit=` → `AdminJobsPage`
 */
export function createAdminRouter({ stats }: AdminRouterOptions): Router {
  const router = Router();
  router.use('/admin', requireAdmin);

  router.get('/admin/summary', async (_req, res) => {
    const body: AdminSummary = AdminSummarySchema.parse(await stats.summary());
    res.json(body);
  });

  router.get('/admin/users', async (req, res) => {
    const { month } = parseRequest(AdminUsersQuerySchema, req.query);
    const body: AdminUsersResponse = AdminUsersResponseSchema.parse(await stats.users(month));
    res.json(body);
  });

  router.get('/admin/jobs', async (req, res) => {
    const query = parseRequest(AdminJobsQuerySchema, req.query);
    const body: AdminJobsPage = AdminJobsPageSchema.parse(await stats.jobs(query));
    res.json(body);
  });

  return router;
}
