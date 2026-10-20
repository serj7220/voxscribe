import { ApiErrorSchema } from '@voxscribe/shared';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { HttpError } from '../lib/http-error';
import { MediaProcessingError } from '../media/ffmpeg';
import { UpstreamError, UpstreamRejectedError, UpstreamTimeoutError } from '../providers/errors';
import { errorHandler } from './error-handler';
import { requestId } from './request-id';

// A minimal app with routes that throw: createApp() has no such routes, and adding test-only
// hooks to it just for these cases isn't worth it.
const app = express()
  .use(requestId)
  .get('/boom', () => {
    throw new Error('secret database details');
  })
  .get('/client-error', () => {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported file type.');
  })
  .get('/validation', () => {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid.', {
      details: [{ field: 'mode', message: 'Unknown mode.' }],
    });
  })
  .get('/extraction', () => {
    throw new MediaProcessingError('ffmpeg exited with code 1', '/tmp/voxscribe/job/upload: …');
  })
  .get('/upstream', () => {
    throw new UpstreamError('openai', 'OpenAI request failed: status 401');
  })
  .get('/upstream-timeout', () => {
    throw new UpstreamTimeoutError('openai', 'OpenAI request timed out');
  })
  .get('/upstream-rejected', () => {
    throw new UpstreamRejectedError('openai', 'OpenAI request failed: status 400');
  })
  .use(errorHandler);

describe('errorHandler', () => {
  it('returns 500 in the ApiError shape with the request id', async () => {
    const response = await request(app).get('/boom').set('X-Request-Id', 'req-1').expect(500);

    const body = ApiErrorSchema.parse(response.body);
    expect(body.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
      requestId: 'req-1',
    });
  });

  it('does not leak the error message or stack to the client', async () => {
    const response = await request(app).get('/boom');

    expect(response.text).not.toContain('secret database details');
    expect(response.text).not.toContain('at ');
  });

  it('returns an HttpError with its status, code and message', async () => {
    const response = await request(app).get('/client-error').expect(415);

    expect(ApiErrorSchema.parse(response.body).error).toMatchObject({
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Unsupported file type.',
    });
    expect(response.body).not.toHaveProperty('error.details');
  });

  it('passes validation details to the client', async () => {
    const response = await request(app).get('/validation').expect(400);

    expect(ApiErrorSchema.parse(response.body).error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'mode', message: 'Unknown mode.' }],
    });
  });

  it('maps an ffmpeg failure to 422 EXTRACTION_FAILED without its stderr', async () => {
    const response = await request(app).get('/extraction').expect(422);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('EXTRACTION_FAILED');
    expect(response.text).not.toContain('/tmp/voxscribe');
  });

  it.each([
    ['/upstream', 502, 'UPSTREAM_ERROR'],
    ['/upstream-timeout', 504, 'UPSTREAM_TIMEOUT'],
    ['/upstream-rejected', 422, 'MEDIA_REJECTED'],
  ])('maps %s to %i %s with a generic message', async (path, status, code) => {
    const response = await request(app).get(path).expect(status);

    const body = ApiErrorSchema.parse(response.body);
    expect(body.error.code).toBe(code);
    expect(body.error.message).not.toContain('OpenAI');
  });
});
