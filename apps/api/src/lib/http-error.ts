import type { ApiErrorCode, ValidationErrorDetail } from '@voxscribe/shared';

export interface HttpErrorOptions extends ErrorOptions {
  /** Per-field problems, sent to the client with `VALIDATION_ERROR`. */
  details?: ValidationErrorDetail[];
}

/**
 * An expected client-facing failure (4xx). The error handler turns it into an ApiError response
 * with this status, code and message — so `message` must be safe to show to the user.
 */
export class HttpError extends Error {
  override readonly name = 'HttpError';
  readonly details: ValidationErrorDetail[] | undefined;

  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    { details, ...options }: HttpErrorOptions = {},
  ) {
    super(message, options);
    this.details = details;
  }
}
