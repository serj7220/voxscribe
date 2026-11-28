import { ApiErrorSchema, HealthResponseSchema } from '@voxscribe/shared';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from './app';
import { createTestAuth, createTestQuota } from './test/create-test-auth';
import { createTestJobs } from './test/create-test-jobs';

const app = createApp({
  logger: pino({ level: 'silent' }),
  version: '1.2.3-test',
  auth: createTestAuth(),
  jobs: createTestJobs(),
  quota: createTestQuota(),
});

describe('GET /api/health', () => {
  it('returns 200 with a body matching the shared schema', async () => {
    const response = await request(app).get('/api/health').expect(200);

    const body = HealthResponseSchema.parse(response.body);
    expect(body.status).toBe('ok');
    expect(body.version).toBe('1.2.3-test');
    expect(body.commit).toBeNull();
  });

  it('names the commit of the running image', async () => {
    const built = createApp({
      logger: pino({ level: 'silent' }),
      version: '1.2.3-test',
      commit: '8f791ec5d0c4b2a1e3f6a7b8c9d0e1f2a3b4c5d6',
      auth: createTestAuth(),
      jobs: createTestJobs(),
      quota: createTestQuota(),
    });

    const response = await request(built).get('/api/health').expect(200);

    expect(HealthResponseSchema.parse(response.body).commit).toBe(
      '8f791ec5d0c4b2a1e3f6a7b8c9d0e1f2a3b4c5d6',
    );
  });
});

describe('request log', () => {
  function createLoggedApp(trustProxy: boolean | number) {
    const lines: Record<string, unknown>[] = [];
    const logger = pino(
      { level: 'debug' },
      {
        write: (line: string) => {
          lines.push(JSON.parse(line) as Record<string, unknown>);
        },
      },
    );
    const logged = createApp({
      logger,
      version: '1.2.3-test',
      auth: createTestAuth(),
      jobs: createTestJobs(),
      quota: createTestQuota(),
      trustProxy,
    });
    return { app: logged, lines };
  }

  it.each([
    // One hop (the web container's Caddy): its X-Forwarded-For entry is the client; whatever the
    // client itself put in front of it is ignored.
    ['the address the trusted proxy saw', 1, /^203\.0\.113\.7$/],
    // supertest connects over loopback: IPv4, or IPv4-mapped IPv6.
    ['the socket address without a trusted proxy', false, /^(::ffff:)?127\.0\.0\.1$/],
  ] as const)('names the client IP: %s', async (_case, trustProxy, clientIp) => {
    const { app: logged, lines } = createLoggedApp(trustProxy);

    await request(logged)
      .get('/api/config')
      .set('X-Forwarded-For', '198.51.100.1, 203.0.113.7')
      .expect(200);

    const line = lines.find(({ msg }) => msg === 'request completed');
    expect(line?.['clientIp']).toMatch(clientIp);
  });

  // pino levels: 20 = debug, 30 = info.
  it.each(['/api/health', '/api/health?probe=uptime'])(
    'logs a successful health check (%s) at debug',
    async (path) => {
      const { app: logged, lines } = createLoggedApp(false);

      await request(logged).get(path).expect(200);

      expect(lines.find(({ msg }) => msg === 'request completed')?.['level']).toBe(20);
    },
  );

  it('logs every other request at info, as before', async () => {
    const { app: logged, lines } = createLoggedApp(false);

    await request(logged).get('/api/config').expect(200);
    await request(logged).get('/api/healthz').expect(404);

    expect(
      lines.filter(({ msg }) => msg === 'request completed').map(({ level }) => level),
    ).toEqual([30, 30]);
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
