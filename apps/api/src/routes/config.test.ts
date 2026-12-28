import { ConfigResponseSchema } from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { type AppOptions, createApp } from '../app';
import { createTestAuth, createTestQuota } from '../test/create-test-auth';
import { createTestJobs } from '../test/create-test-jobs';

function createTestApp(
  options: Pick<AppOptions, 'maxMediaDurationSec' | 'auditRetentionMonths'> = {},
) {
  return createApp({
    logger: pino({ level: 'silent' }),
    version: 'test',
    auth: createTestAuth(),
    jobs: createTestJobs(),
    quota: createTestQuota(),
    ...options,
  });
}

describe('GET /api/config', () => {
  it('reports the defaults, without a session', async () => {
    const response = await request(createTestApp()).get('/api/config').expect(200);

    expect(ConfigResponseSchema.parse(response.body)).toEqual({
      maxMediaDurationSec: 3600,
      auditRetentionMonths: 12,
    });
  });

  it('reports the server settings', async () => {
    const app = createTestApp({ maxMediaDurationSec: 60, auditRetentionMonths: 6 });
    const response = await request(app).get('/api/config').expect(200);

    expect(ConfigResponseSchema.parse(response.body)).toEqual({
      maxMediaDurationSec: 60,
      auditRetentionMonths: 6,
    });
  });
});
