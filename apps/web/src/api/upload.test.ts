import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { FakeXhr, installNetworkFakes } from '../test/fakes';
import { ApiRequestError } from './client';
import { uploadWithProgress } from './upload';

const Schema = z.object({ jobId: z.string() });

function setup() {
  installNetworkFakes();
  const body = new FormData();
  body.append('mode', 'transcript');
  return { body };
}

const lastXhr = () => FakeXhr.last();

describe('uploadWithProgress', () => {
  it('posts the body to /api and resolves with the validated response', async () => {
    const { body } = setup();

    const result = uploadWithProgress({ path: '/jobs', body, schema: Schema });
    lastXhr().respond(202, JSON.stringify({ jobId: 'abc' }));

    await expect(result).resolves.toEqual({ jobId: 'abc' });
    expect(lastXhr().open).toHaveBeenCalledWith('POST', '/api/jobs');
    expect(lastXhr().send).toHaveBeenCalledWith(body);
  });

  it('reports upload progress', async () => {
    const { body } = setup();
    const onProgress = vi.fn();

    const result = uploadWithProgress({ path: '/jobs', body, schema: Schema, onProgress });
    lastXhr().progress(50, 200);
    lastXhr().progress(200, 200);
    lastXhr().respond(202, JSON.stringify({ jobId: 'abc' }));
    await result;

    expect(onProgress.mock.calls).toEqual([
      [{ loaded: 50, total: 200 }],
      [{ loaded: 200, total: 200 }],
    ]);
  });

  it('turns an ApiError body into ApiRequestError', async () => {
    const { body } = setup();

    const result = uploadWithProgress({ path: '/jobs', body, schema: Schema });
    lastXhr().respond(
      503,
      JSON.stringify({ error: { code: 'JOB_QUEUE_FULL', message: 'Busy.', requestId: 'r1' } }),
    );

    await expect(result).rejects.toMatchObject({
      name: 'ApiRequestError',
      status: 503,
      code: 'JOB_QUEUE_FULL',
      requestId: 'r1',
    });
  });

  it.each([
    [
      'a proxy error page while the API restarts',
      502,
      '<html>Bad gateway</html>',
      'SERVICE_UNAVAILABLE',
    ],
    ['another non-JSON error page', 500, '<html>Oops</html>', 'HTTP_ERROR'],
    ['a success body that breaks the contract', 202, '{"id":1}', 'INVALID_RESPONSE'],
  ])('maps %s', async (_, status, text, code) => {
    const { body } = setup();

    const result = uploadWithProgress({ path: '/jobs', body, schema: Schema });
    lastXhr().respond(status, text);

    await expect(result).rejects.toMatchObject({ code });
  });

  it('passes on how long to wait from Retry-After', async () => {
    const { body } = setup();

    const result = uploadWithProgress({ path: '/jobs', body, schema: Schema });
    lastXhr().respond(
      429,
      JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Slow down.', requestId: 'r2' } }),
      { 'Retry-After': '1740' },
    );

    await expect(result).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfterSec: 1740 });
  });

  it('maps a network failure to NETWORK_ERROR', async () => {
    const { body } = setup();

    const result = uploadWithProgress({ path: '/jobs', body, schema: Schema });
    lastXhr().dispatchEvent(new Event('error'));

    await expect(result).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('aborts the request on abort and rejects with the abort reason', async () => {
    const { body } = setup();
    const controller = new AbortController();

    const result = uploadWithProgress({
      path: '/jobs',
      body,
      schema: Schema,
      signal: controller.signal,
    });
    controller.abort();

    const error = await result.catch((caught: unknown) => caught);
    expect(lastXhr().abort).toHaveBeenCalledOnce();
    expect(error).toBe(controller.signal.reason);
    expect(error).not.toBeInstanceOf(ApiRequestError);
  });

  it('sends nothing when the signal is already aborted', async () => {
    const { body } = setup();
    const controller = new AbortController();
    controller.abort();

    await expect(
      uploadWithProgress({ path: '/jobs', body, schema: Schema, signal: controller.signal }),
    ).rejects.toBe(controller.signal.reason);
    expect(FakeXhr.instances).toHaveLength(0);
  });
});
