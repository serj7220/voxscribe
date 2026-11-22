import type { UseQueryResult } from '@tanstack/react-query';
import type { HealthResponse } from '@voxscribe/shared';

import { useHealthQuery } from '../api/health';
import { StatusBadge, type StatusBadgeProps } from './ui/StatusBadge';

function toBadgeProps(health: UseQueryResult<HealthResponse>): StatusBadgeProps {
  if (health.isPending) {
    return { state: 'loading' };
  }
  if (health.isError) {
    return { state: 'error', message: health.error.message };
  }
  return { state: 'ok', version: health.data.version, commit: health.data.commit };
}

/** API health badge for the app header. */
export function ApiStatus() {
  const health = useHealthQuery();
  return <StatusBadge {...toBadgeProps(health)} />;
}
