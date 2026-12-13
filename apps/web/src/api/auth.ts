import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AuthProvidersResponseSchema,
  type DevLoginRequest,
  LogoutResponseSchema,
  type MeResponse,
  MeResponseSchema,
} from '@voxscribe/shared';

import { apiFetch } from './client';

export const meQueryKey = ['me'] as const;
export const providersQueryKey = ['auth', 'providers'] as const;

/**
 * `GET /api/me` — the one answer to "who is signed in?" for the whole app: the route guard, the
 * header and the quota check all read this query, so invalidating it is how the app reacts to a
 * sign-in, a sign-out or an expired session. The server never answers it with a 401.
 */
export function useMeQuery() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: ({ signal }) => apiFetch('/me', MeResponseSchema, { signal }),
    // Refetched when the tab gets focus again after this — enough to notice an expired session.
    staleTime: 30_000,
  });
}

/** The sign-in options this server has configured; they change only with a restart. */
export function useProvidersQuery() {
  return useQuery({
    queryKey: providersQueryKey,
    queryFn: ({ signal }) => apiFetch('/auth/providers', AuthProvidersResponseSchema, { signal }),
    staleTime: Infinity,
  });
}

/**
 * Where the browser goes to sign in with a provider. A full page load, not `fetch`: the flow is a
 * chain of top-level redirects through the provider's own pages, and the server's transaction
 * cookie must come back on the callback navigation. `signup` opens the IdP's sign-up screen.
 */
export function getLoginUrl(
  providerId: string,
  returnTo: string,
  intent: 'login' | 'signup' = 'login',
): string {
  const query = new URLSearchParams({ returnTo, ...(intent === 'signup' && { intent }) });
  return `/api/auth/login/${encodeURIComponent(providerId)}?${query.toString()}`;
}

/** `POST /api/auth/dev-login` (`AUTH_MODE=dev` only) — signs in as any email, no provider. */
export function useDevLoginMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: DevLoginRequest) =>
      apiFetch('/auth/dev-login', MeResponseSchema, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      }),
    onSuccess: async (me: MeResponse) => {
      // The answer has the user but no quota yet: show the user at once, then fetch the rest.
      queryClient.setQueryData(meQueryKey, me);
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
    },
  });
}

/**
 * `POST /api/auth/logout` answers `{ redirectTo }` (the IdP's logout page or `/login`); whatever
 * the previous user had in the cache goes too.
 */
export function useLogoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch('/auth/logout', LogoutResponseSchema, { method: 'POST' }),
    onSuccess: () => {
      // Every `jobQueryKey(…)` — written out, since `jobs.ts` already imports from this module.
      queryClient.removeQueries({ queryKey: ['job'] });
      // The local history read into memory (it stays in IndexedDB, keyed by the account).
      queryClient.removeQueries({ queryKey: ['history'] });
      queryClient.setQueryData<MeResponse>(meQueryKey, { user: null });
    },
  });
}
