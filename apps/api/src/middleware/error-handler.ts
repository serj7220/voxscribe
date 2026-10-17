import type { ApiError } from '@voxscribe/shared';
import type { ErrorRequestHandler } from 'express';

import { toErrorResponse } from '../lib/error-response';
import { getRequestId } from './request-id';

/**
 * Turns every error into the ApiError shape (the mapping itself is in `toErrorResponse`).
 * For 5xx the details never reach the client — pino-http logs them from `res.err` together with
 * the request id.
 */
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  // Too late to send a JSON body — let Express close the connection.
  if (res.headersSent) {
    next(err);
    return;
  }

  const { status, code, message, details } = toErrorResponse(err);

  // Client errors are expected and logged by pino-http as a normal 4xx line; only server-side
  // failures are attached as errors, so they are logged with the stack and `cause`.
  if (status >= 500) {
    res.err = err instanceof Error ? err : new Error('Non-Error value thrown', { cause: err });
  }

  const body: ApiError = {
    error: { code, message, requestId: getRequestId(req), ...(details && { details }) },
  };
  res.status(status).json(body);
};
