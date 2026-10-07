import type { ApiError } from '@voxscribe/shared';
import type { RequestHandler } from 'express';

import { getRequestId } from './request-id';

export const notFound: RequestHandler = (req, res) => {
  const body: ApiError = {
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.path} not found`,
      requestId: getRequestId(req),
    },
  };
  res.status(404).json(body);
};
