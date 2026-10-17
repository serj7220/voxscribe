import { ApiErrorSchema, HealthResponseSchema } from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from './app';
import { createFakeLlmProvider } from './providers/llm/fake';
import { createFakeTranscriptionProvider } from './providers/transcription/fake';
import { createTestJobs } from './test/create-test-jobs';

const app = createApp({
  logger: pino({ level: 'silent' }),
  version: '1.2.3-test',
  transcriptionProvider: createFakeTranscriptionProvider(),
  llmProvider: createFakeLlmProvider(),
  llm: { maxOutputTokens: 1000, chunkChars: 12_000, concurrency: 3 },
  jobs: createTestJobs(),
});

describe('GET /api/health', () => {
  it('returns 200 with a body matching the shared schema', async () => {
    const response = await request(app).get('/api/health').expect(200);

    const body = HealthResponseSchema.parse(response.body);
    expect(body.status).toBe('ok');
    expect(body.version).toBe('1.2.3-test');
  });
});

describe('unknown route', () => {
  it('returns 404 in the ApiError shape with the request id', async () => {
    const response = await request(app).get('/api/nope').expect(404);

    const body = ApiErrorSchema.parse(response.body);
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBe(response.get('X-Request-Id'));
  });
});

describe('X-Request-Id', () => {
  it('generates an id when the client sends none', async () => {
    const response = await request(app).get('/api/health');

    expect(response.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reuses a safe incoming id', async () => {
    const response = await request(app).get('/api/health').set('X-Request-Id', 'proxy-id_42');

    expect(response.get('X-Request-Id')).toBe('proxy-id_42');
  });

  it('replaces an unsafe incoming id', async () => {
    const response = await request(app).get('/api/health').set('X-Request-Id', 'bad id\twith tab');

    expect(response.get('X-Request-Id')).not.toBe('bad id\twith tab');
  });
});
