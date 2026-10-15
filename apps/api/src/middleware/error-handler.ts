import type { ApiError, ApiErrorCode, ValidationErrorDetail } from '@voxscribe/shared';
import type { ErrorRequestHandler } from 'express';

import { HttpError } from '../lib/http-error';
import { UpstreamError, UpstreamTimeoutError } from '../providers/errors';
import { getRequestId } from './request-id';

interface ErrorResponse {
  status: number;
  code: ApiErrorCode;
  message: string;
  details?: ValidationErrorDetail[] | undefined;
}

/**
 * Turns every error into the ApiError shape. Client errors (`HttpError`) keep their status and
 * message; provider failures become 502/504 and anything else a generic 500. For 5xx the details
 * never reach the client — pino-http logs them from `res.err` together with the request id.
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

function toErrorResponse(err: unknown): ErrorResponse {
  if (err instanceof HttpError) {
    return { status: err.status, code: err.code, message: err.message, details: err.details };
  }
  // Before UpstreamError: the timeout error is its subclass.
  if (err instanceof UpstreamTimeoutError) {
    return {
      status: 504,
      code: 'UPSTREAM_TIMEOUT',
      message: 'The AI service did not respond in time. Please try again.',
    };
  }
  if (err instanceof UpstreamError) {
    return {
      status: 502,
      code: 'UPSTREAM_ERROR',
      message: 'The AI service failed to process the request. Please try again later.',
    };
  }
  return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' };
}
