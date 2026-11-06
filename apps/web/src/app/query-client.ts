import {
  MutationCache,
  QueryCache,
  QueryClient,
  type QueryClientConfig,
} from '@tanstack/react-query';

import { meQueryKey } from '../api/auth';
import { ApiRequestError } from '../api/client';

/**
 * Errors that mean the cached "who am I" is out of date: the session has expired (401), the
 * account was taken off the allowlist (403 `NOT_ALLOWED`), or the minutes ran out.
 */
function makesMeStale(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.status === 401 || error.code === 'NOT_ALLOWED' || error.code === 'QUOTA_EXCEEDED')
  );
}

/**
 * The app's QueryClient. Every query and mutation error passes through the caches' `onError`, so
 * this is the one place that turns such an error into a fresh `GET /api/me` — the route guard
 * reads that query and sends the user to the login page (or the "no access" page) by itself.
 * `apiFetch` stays a plain function with no idea of React Query.
 */
export function createQueryClient(config: QueryClientConfig = {}): QueryClient {
  const queryClient: QueryClient = new QueryClient({
    ...config,
    queryCache: new QueryCache({
      onError: (error, query) => {
        // `/api/me` itself never answers 401; this only stops a loop if it ever did.
        if (makesMeStale(error) && query.queryKey[0] !== meQueryKey[0]) {
          void queryClient.invalidateQueries({ queryKey: meQueryKey });
        }
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (makesMeStale(error)) {
          void queryClient.invalidateQueries({ queryKey: meQueryKey });
        }
      },
    }),
  });
  return queryClient;
}
