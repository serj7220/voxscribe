import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { apiFetch, ApiRequestError } from './client';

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
});
