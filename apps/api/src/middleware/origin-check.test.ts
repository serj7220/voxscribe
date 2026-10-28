import { ApiErrorSchema } from '@voxscribe/shared';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from './error-handler';
import { originCheck } from './origin-check';

const APP_ORIGIN = 'https://voxscribe.example.com';

const app = express();
app.use(originCheck(APP_ORIGIN));
app.all('/thing', (_req, res) => {
  res.status(204).end();
});
app.use(errorHandler);

describe('originCheck', () => {
  it.each(['post', 'put', 'patch', 'delete'] as const)(
    'lets a same-origin %s through',
    async (method) => {
      await request(app)[method]('/thing').set('Origin', APP_ORIGIN).expect(204);
    },
  );

  it('falls back to the Referer when there is no Origin', async () => {
    await request(app).post('/thing').set('Referer', `${APP_ORIGIN}/jobs/1?x=y`).expect(204);
  });

  it.each([
    ['a foreign origin', { Origin: 'https://evil.example.com' }],
    ['another scheme', { Origin: 'http://voxscribe.example.com' }],
    ['another port', { Origin: 'https://voxscribe.example.com:8443' }],
    ['a look-alike host', { Origin: 'https://voxscribe.example.com.evil.com' }],
    ['the null origin', { Origin: 'null' }],
    ['no Origin and no Referer', {}],
    ['a foreign Referer', { Referer: 'https://evil.example.com/page' }],
    ['a malformed Referer', { Referer: 'not a url' }],
    // `Origin` wins: a page can't make the browser drop it to fall back to a forged Referer.
    [
      'a foreign Origin with our Referer',
      { Origin: 'https://evil.example.com', Referer: `${APP_ORIGIN}/` },
    ],
  ])('refuses a POST with %s', async (_case, headers) => {
    const response = await request(app).post('/thing').set(headers).expect(403);

    expect(ApiErrorSchema.parse(response.body).error.code).toBe('CSRF_REJECTED');
  });

  it.each(['get', 'head', 'options'] as const)(
    'lets a %s through from anywhere',
    async (method) => {
      await request(app)[method]('/thing').set('Origin', 'https://evil.example.com').expect(204);
    },
  );
});
