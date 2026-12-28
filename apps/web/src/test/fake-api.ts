import type { User } from '@voxscribe/shared';
import { vi } from 'vitest';

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>;

/** `'GET /api/me'` → the answer. A route that isn't listed answers 404 and fails the test's intent. */
export type FakeRoutes = Record<string, Handler>;

/**
 * Stubs `fetch` with a tiny router: one handler per method and path. Handlers can be replaced
 * during a test (e.g. `/api/me` turns anonymous after a 401), so the routes object is returned.
 * The usual background requests (health, config) get a harmless answer by default.
 */
export function installFakeApi(routes: FakeRoutes) {
  const all: FakeRoutes = {
    'GET /api/health': () =>
      Response.json({
        status: 'ok',
        version: '0.0.0',
        commit: null,
        uptimeSec: 1,
        timestamp: '2026-10-17T10:00:00.000Z',
      }),
    'GET /api/config': () => Response.json({ maxMediaDurationSec: 3600, auditRetentionMonths: 12 }),
    ...routes,
  };
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${toUrl(input)}`;
    const handler = all[key];
    return Promise.resolve(
      handler
        ? handler(init)
        : Response.json({ error: { code: 'NOT_FOUND', message: key } }, { status: 404 }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return { routes: all, fetchMock };
}

/** The keys the test sent to the fake API, e.g. `['GET /api/me', 'POST /api/auth/logout']`. */
export function calledRoutes(fetchMock: ReturnType<typeof installFakeApi>['fetchMock']): string[] {
  return fetchMock.mock.calls.map(([input, init]) => `${init?.method ?? 'GET'} ${toUrl(input)}`);
}

function toUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

export const ada: User = {
  id: 'dev:ada@example.com',
  provider: 'dev',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  role: 'user',
  allowed: true,
};

export const eve: User = {
  ...ada,
  id: 'dev:eve@example.com',
  email: 'eve@example.com',
  name: 'Eve',
  allowed: false,
};

export const admin: User = {
  ...ada,
  id: 'dev:root@example.com',
  email: 'root@example.com',
  name: 'Root',
  role: 'admin',
};
