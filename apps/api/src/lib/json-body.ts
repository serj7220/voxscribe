import express, { type RequestHandler } from 'express';

import { HttpError } from './http-error';

/**
 * `express.json()` whose errors are client errors: body-parser throws plain errors with a
 * `status`, which the error handler would turn into a 500.
 */
export function jsonBody(limit: string): RequestHandler {
  const parse = express.json({ limit });
  return (req, res, next) => {
    parse(req, res, (error?: unknown) => {
      if (error === undefined) {
        next();
        return;
      }
      const tooLarge = (error as { type?: unknown }).type === 'entity.too.large';
      next(
        tooLarge
          ? new HttpError(413, 'BAD_REQUEST', 'The request body is too large.', { cause: error })
          : new HttpError(400, 'BAD_REQUEST', 'The request body is not valid JSON.', {
              cause: error,
            }),
      );
    });
  };
}
