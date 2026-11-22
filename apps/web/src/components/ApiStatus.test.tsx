import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ApiError, HealthResponse } from '@voxscribe/shared';
import { describe, expect, it, vi } from 'vitest';

import { ApiStatus } from './ApiStatus';

function mockFetch(status: number, body: unknown) {
  const fetchMock = vi.fn(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderApiStatus() {
  // A fresh client per test: no cache shared between tests, no retries slowing down error cases.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ApiStatus />
    </QueryClientProvider>,
  );
}

describe('ApiStatus', () => {
  it('shows the API status and version when the API is healthy', async () => {
    const health: HealthResponse = {
      status: 'ok',
      version: '1.2.3',
      commit: null,
      uptimeSec: 10,
      timestamp: '2026-10-07T12:00:00.000Z',
    };
    const fetchMock = mockFetch(200, health);

    renderApiStatus();

    expect(screen.getByRole('status').textContent).toBe('Checking API…');
    expect(await screen.findByText('API ok · v1.2.3')).toBeDefined();
    expect(fetchMock).toHaveBeenCalledWith('/api/health', expect.anything());
  });

  it('shows the short commit of a deployed API', async () => {
    const health: HealthResponse = {
      status: 'ok',
      version: '1.2.3',
      commit: '8f791ec5d0c4b2a1e3f6a7b8c9d0e1f2a3b4c5d6',
      uptimeSec: 10,
      timestamp: '2026-10-07T12:00:00.000Z',
    };
    mockFetch(200, health);

    renderApiStatus();

    expect(await screen.findByText('API ok · v1.2.3 · 8f791ec')).toBeDefined();
  });

  it('shows the error message when the API responds with an ApiError', async () => {
    const error: ApiError = { error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } };
    mockFetch(500, error);

    renderApiStatus();

    expect(await screen.findByText('API unavailable: Internal server error')).toBeDefined();
  });

  it('treats a response that breaks the contract as an error', async () => {
    mockFetch(200, { status: 'ok' });

    renderApiStatus();

    expect(
      await screen.findByText('API unavailable: Unexpected response from the API'),
    ).toBeDefined();
  });
});
