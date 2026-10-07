import type { ApiError } from '@voxscribe/shared';
import type { ErrorRequestHandler } from 'express';

import { getRequestId } from './request-id';

/**
 * Last-resort handler: any unhandled error becomes a generic 500 in the ApiError shape.
 * Details (message, stack) never reach the client — pino-http logs them from `res.err`
 * together with the request id, so a user report can be matched to the log line.
 */
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  // Too late to send a JSON body — let Express close the connection.
  if (res.headersSent) {
    next(err);
    return;
  }

  res.err = err instanceof Error ? err : new Error('Non-Error value thrown', { cause: err });

  const body: ApiError = {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
      requestId: getRequestId(req),
    },
  };
  res.status(500).json(body);
};
