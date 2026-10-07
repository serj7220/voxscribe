import { ApiErrorSchema } from '@voxscribe/shared';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from './error-handler';
import { requestId } from './request-id';

// A minimal app with a route that throws: createApp() has no such route, and adding a test-only
// hook to it just for this case isn't worth it.
const app = express()
  .use(requestId)
  .get('/boom', () => {
    throw new Error('secret database details');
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
});
