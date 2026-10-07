import type { UseQueryResult } from '@tanstack/react-query';
import type { HealthResponse } from '@voxscribe/shared';

import { useHealthQuery } from '../api/health';
import { StatusBadge, type StatusBadgeProps } from '../components/ui/StatusBadge';

function toBadgeProps(health: UseQueryResult<HealthResponse>): StatusBadgeProps {
  if (health.isPending) {
    return { state: 'loading' };
  }
  if (health.isError) {
    return { state: 'error', message: health.error.message };
  }
  return { state: 'ok', version: health.data.version };
}

export function HomePage() {
  const health = useHealthQuery();

  return (
    <section className="flex flex-col items-center gap-6 text-center">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">VoxScribe</h1>
      <p className="max-w-md text-lg text-slate-600">
        Upload a video or audio file — get a transcript, a translation or a summary in any language.
      </p>
      <StatusBadge {...toBadgeProps(health)} />
    </section>
  );
}
