import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type AccessAddRequestInput,
  AccessEntrySchema,
  AccessListSchema,
  AccessRequestListSchema,
  AdminJobsPageSchema,
  type AdminJobsQueryInput,
  AdminSummarySchema,
  AdminUsersResponseSchema,
} from '@voxscribe/shared';
import { z } from 'zod';

import { apiFetch } from './client';

export const adminQueryKeys = {
  all: ['admin'] as const,
  summary: ['admin', 'summary'] as const,
  users: ['admin', 'users'] as const,
  jobs: (filters: AdminJobsFilters) => ['admin', 'jobs', filters] as const,
  access: ['admin', 'access'] as const,
  accessRequests: ['admin', 'access-requests'] as const,
};

/** The filters the admin page offers; the cursor and the page size are the query's own. */
export type AdminJobsFilters = Pick<AdminJobsQueryInput, 'email' | 'status'>;

/** `GET /api/admin/summary` — today, this month, the global cap, audit log problems. */
export function useAdminSummaryQuery() {
  return useQuery({
    queryKey: adminQueryKeys.summary,
    queryFn: ({ signal }) => apiFetch('/admin/summary', AdminSummarySchema, { signal }),
  });
}

/** `GET /api/admin/users` — this month's usage per email. */
export function useAdminUsersQuery() {
  return useQuery({
    queryKey: adminQueryKeys.users,
    queryFn: ({ signal }) => apiFetch('/admin/users', AdminUsersResponseSchema, { signal }),
  });
}

/**
 * `GET /api/admin/jobs`, newest first, a page at a time: each page's `nextCursor` asks for the
 * next one ("Load more"). New filters are a new query, starting from the first page.
 */
export function useAdminJobsQuery(filters: AdminJobsFilters) {
  return useInfiniteQuery({
    queryKey: adminQueryKeys.jobs(filters),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries({ ...filters, cursor: pageParam })) {
        if (value !== undefined && value !== '') {
          query.set(name, value);
        }
      }
      const search = query.size > 0 ? `?${query.toString()}` : '';
      return apiFetch(`/admin/jobs${search}`, AdminJobsPageSchema, { signal });
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

/** `GET /api/admin/access` — the allowlist: config entries, admin-page entries, domains, admins. */
export function useAccessListQuery() {
  return useQuery({
    queryKey: adminQueryKeys.access,
    queryFn: ({ signal }) => apiFetch('/admin/access', AccessListSchema, { signal }),
  });
}

/** After an access change: the list, and the summary as the spec asks (cheap to refetch). */
function useInvalidateAccess() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.access }),
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.summary }),
    ]);
}

/** `POST /api/admin/access` — `201` new, `200` already there; both end with the entry. */
export function useAllowEmailMutation() {
  const invalidate = useInvalidateAccess();
  return useMutation({
    mutationFn: (request: AccessAddRequestInput) =>
      apiFetch('/admin/access', AccessEntrySchema, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      }),
    onSuccess: invalidate,
  });
}

/** `DELETE /api/admin/access/:email` — `204`, also when the email was already gone. */
export function useRevokeEmailMutation() {
  const invalidate = useInvalidateAccess();
  return useMutation({
    mutationFn: (email: string) =>
      apiFetch(`/admin/access/${encodeURIComponent(email)}`, z.undefined(), { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

/** `GET /api/admin/access-requests` — pending requests, oldest first. Also the header badge. */
export function useAccessRequestsQuery({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: adminQueryKeys.accessRequests,
    queryFn: ({ signal }) =>
      apiFetch('/admin/access-requests', AccessRequestListSchema, { signal }),
    enabled,
  });
}

/** After a request is closed: the requests, the allowlist and the summary. */
function useInvalidateRequests() {
  const queryClient = useQueryClient();
  const invalidateAccess = useInvalidateAccess();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: adminQueryKeys.accessRequests }),
      invalidateAccess(),
    ]);
}

/** `POST /api/admin/access-requests/:email/approve` — adds the email, closes the request. */
export function useApproveRequestMutation() {
  const invalidate = useInvalidateRequests();
  return useMutation({
    mutationFn: (email: string) =>
      apiFetch(`/admin/access-requests/${encodeURIComponent(email)}/approve`, z.undefined(), {
        method: 'POST',
      }),
    // Also after a 404 (another admin was faster): the list is out of date either way.
    onSettled: invalidate,
  });
}

/** `DELETE /api/admin/access-requests/:email` — closes the request without access. */
export function useDismissRequestMutation() {
  const invalidate = useInvalidateRequests();
  return useMutation({
    mutationFn: (email: string) =>
      apiFetch(`/admin/access-requests/${encodeURIComponent(email)}`, z.undefined(), {
        method: 'DELETE',
      }),
    onSettled: invalidate,
  });
}
