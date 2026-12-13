import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { apiFetch, ApiRequestError, parseRetryAfter } from './client';

const Schema = z.object({ ok: z.boolean() });

describe('apiFetch', () => {
  it('maps a network failure to NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(apiFetch('/x', Schema)).rejects.toMatchObject({
      name: 'ApiRequestError',
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('rethrows the abort error of a cancelled request as is', async () => {
    const abortError = new DOMException('The operation was aborted.', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError));
    const controller = new AbortController();
    controller.abort();

    const error = await apiFetch('/x', Schema, { signal: controller.signal }).catch(
      (error: unknown) => error,
    );

    expect(error).toBe(abortError);
    expect(error).not.toBeInstanceOf(ApiRequestError);
  });

  it.each([502, 503, 504])(
    'maps a %i without an ApiError body (the proxy, while the API restarts) to SERVICE_UNAVAILABLE',
    async (status) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status })),
      );

      await expect(apiFetch('/x', Schema)).rejects.toMatchObject({
        status,
        code: 'SERVICE_UNAVAILABLE',
      });
    },
  );

  it('keeps the API’s own code for a 503 with an ApiError body', async () => {
    const body = { error: { code: 'SERVER_RESTARTING', message: 'Restarting.', requestId: 'r1' } };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status: 503 })));

    await expect(apiFetch('/x', Schema)).rejects.toMatchObject({ code: 'SERVER_RESTARTING' });
  });

  it('passes on how long to wait from Retry-After', async () => {
    const body = { error: { code: 'RATE_LIMITED', message: 'Slow down.', requestId: 'r1' } };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(Response.json(body, { status: 429, headers: { 'Retry-After': '90' } })),
    );

    await expect(apiFetch('/x', Schema)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSec: 90,
    });
  });
});

describe('parseRetryAfter', () => {
  it.each([
    ['120', 120],
    [' 5 ', 5],
    ['Wed, 21 Oct 2026 07:28:00 GMT', undefined],
    ['-1', undefined],
    [null, undefined],
  ])('%s → %s', (value, expected) => {
    expect(parseRetryAfter(value)).toBe(expected);
  });
});
