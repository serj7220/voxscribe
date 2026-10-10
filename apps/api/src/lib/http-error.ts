import type { ApiErrorCode } from '@voxscribe/shared';

/**
 * An expected client-facing failure (4xx). The error handler turns it into an ApiError response
 * with this status, code and message — so `message` must be safe to show to the user.
 */
export class HttpError extends Error {
  override readonly name = 'HttpError';

  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
