import { ConfigResponseSchema } from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { createTestAuth, createTestQuota } from '../test/create-test-auth';
import { createTestJobs } from '../test/create-test-jobs';

function createTestApp(maxMediaDurationSec?: number) {
  return createApp({
    logger: pino({ level: 'silent' }),
    version: 'test',
    auth: createTestAuth(),
    jobs: createTestJobs(),
    quota: createTestQuota(),
    ...(maxMediaDurationSec !== undefined && { maxMediaDurationSec }),
  });
}

describe('GET /api/config', () => {
  it('reports the hard limit by default, without a session', async () => {
    const response = await request(createTestApp()).get('/api/config').expect(200);

    expect(ConfigResponseSchema.parse(response.body)).toEqual({ maxMediaDurationSec: 3600 });
  });

  it('reports a lower server limit', async () => {
    const response = await request(createTestApp(60)).get('/api/config').expect(200);

    expect(ConfigResponseSchema.parse(response.body)).toEqual({ maxMediaDurationSec: 60 });
  });
});
