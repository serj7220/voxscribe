import { useQuery } from '@tanstack/react-query';
import { HealthResponseSchema } from '@voxscribe/shared';

import { apiFetch } from './client';

export const healthQueryKey = ['health'] as const;

export function useHealthQuery() {
  return useQuery({
    queryKey: healthQueryKey,
    queryFn: ({ signal }) => apiFetch('/health', HealthResponseSchema, { signal }),
  });
}
