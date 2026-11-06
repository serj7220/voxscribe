import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import type { PropsWithChildren } from 'react';

import { createQueryClient } from './query-client';

const queryClient = createQueryClient({
  defaultOptions: {
    queries: { retry: 1 },
  },
});

export function Providers({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {/* The package resolves to a no-op in production builds, so it never ships to users. */}
      <ReactQueryDevtools />
    </QueryClientProvider>
  );
}
