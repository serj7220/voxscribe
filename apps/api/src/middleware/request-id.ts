import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import type { RequestHandler } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** Incoming ids end up in logs, so only short ids of safe characters are reused. */
const SAFE_REQUEST_ID = /^[\w-]{1,128}$/;

/** Reuses the caller's `X-Request-Id` (e.g. from a proxy) or generates one, and echoes it back. */
export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get(REQUEST_ID_HEADER);
  const id = incoming !== undefined && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  req.id = id;
  res.setHeader(REQUEST_ID_HEADER, id);
  next();
};

/** pino-http types `req.id` loosely (`string | number | object`); we only ever store strings. */
export function getRequestId(req: IncomingMessage): string | undefined {
  return typeof req.id === 'string' ? req.id : undefined;
}
