import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * The request log line must not carry what the sign-in passes in URLs: the provider's one-time
 * `code` and `state` in our callback, and `state` / `nonce` / the PKCE challenge in the
 * redirect to the provider. For `/api/auth/*` the query is dropped from `url`, `query` and the
 * `Location` header; every other route keeps its full log line.
 *
 * pino-http calls these with its standard serialized objects; `raw` is the Node object.
 */
const AUTH_PREFIX = '/api/auth/';

const withoutQuery = (url: string) => url.split('?')[0] ?? url;

interface SerializedRequest {
  url?: string;
  query?: unknown;
}

interface SerializedResponse {
  headers?: Record<string, unknown>;
  // `originalUrl`: Express strips the mount path from `url` inside a router.
  raw?: ServerResponse & { req: IncomingMessage & { originalUrl?: string } };
}

export function serializeRequest<T extends SerializedRequest>(req: T): T {
  if (!req.url?.startsWith(AUTH_PREFIX)) {
    return req;
  }
  const { query: _query, ...rest } = req;
  return { ...rest, url: withoutQuery(req.url) } as T;
}

export function serializeResponse<T extends SerializedResponse>(res: T): T {
  const path = res.raw?.req.originalUrl ?? res.raw?.req.url;
  const location = res.headers?.['location'];
  if (path === undefined || !path.startsWith(AUTH_PREFIX) || typeof location !== 'string') {
    return res;
  }
  return { ...res, headers: { ...res.headers, location: withoutQuery(location) } };
}
