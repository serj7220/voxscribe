import { useQuery } from '@tanstack/react-query';
import { ConfigResponseSchema, MAX_MEDIA_DURATION_SEC } from '@voxscribe/shared';

import { apiFetch } from './client';

export const configQueryKey = ['config'] as const;

/** The server's limits; they don't change while the page is open, so fetched once. */
export function useConfigQuery() {
  return useQuery({
    queryKey: configQueryKey,
    queryFn: ({ signal }) => apiFetch('/config', ConfigResponseSchema, { signal }),
    staleTime: Infinity,
  });
}

/**
 * The longest recording this server accepts, in seconds — `undefined` while it is loading (the
 * form waits). If the config can't be loaded, the shared hard limit: the server still enforces
 * its own, so the worst case is a refusal after the upload instead of before it.
 */
export function useMaxDurationSec(): number | undefined {
  const { data, isError } = useConfigQuery();
  if (data) {
    return data.maxMediaDurationSec;
  }
  return isError ? MAX_MEDIA_DURATION_SEC : undefined;
}
