import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type AccessRequestCreateInput, MyAccessRequestSchema } from '@voxscribe/shared';

import { apiFetch } from './client';

export const myAccessRequestQueryKey = ['access-request', 'mine'] as const;

/** `GET /api/access-requests/mine` — whether this user has a request waiting. */
export function useMyAccessRequestQuery() {
  return useQuery({
    queryKey: myAccessRequestQueryKey,
    queryFn: ({ signal }) => apiFetch('/access-requests/mine', MyAccessRequestSchema, { signal }),
  });
}

/** `POST /api/access-requests` — the answer is the same shape, so it goes straight into the cache. */
export function useRequestAccessMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: AccessRequestCreateInput) =>
      apiFetch('/access-requests', MyAccessRequestSchema, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      }),
    onSuccess: (mine) => {
      queryClient.setQueryData(myAccessRequestQueryKey, mine);
    },
  });
}
