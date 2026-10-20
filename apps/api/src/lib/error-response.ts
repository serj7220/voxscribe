import type { ApiErrorCode, ValidationErrorDetail } from '@voxscribe/shared';

import { MediaProcessingError } from '../media/ffmpeg';
import { UpstreamError, UpstreamRejectedError, UpstreamTimeoutError } from '../providers/errors';
import { HttpError } from './http-error';

export interface ErrorResponse {
  status: number;
  code: ApiErrorCode;
  /** Safe to show to the user: never the original error's message for 5xx. */
  message: string;
  details?: ValidationErrorDetail[] | undefined;
}

/**
 * Maps any error to what the client may see. Shared by the HTTP error handler and the job
 * runner (a failed job carries the same code and message a synchronous request would get).
 * Client errors (`HttpError`) keep their status and message; media and provider failures get
 * fixed messages; anything else is a generic 500.
 */
export function toErrorResponse(err: unknown): ErrorResponse {
  if (err instanceof HttpError) {
    return { status: err.status, code: err.code, message: err.message, details: err.details };
  }
  // ffmpeg's stderr stays in the log: it may contain server paths.
  if (err instanceof MediaProcessingError) {
    return {
      status: 422,
      code: 'EXTRACTION_FAILED',
      message: 'Could not read the audio from this file. It may be damaged or have no sound.',
    };
  }
  // Before UpstreamError: the timeout and rejected errors are its subclasses.
  if (err instanceof UpstreamRejectedError) {
    return {
      status: 422,
      code: 'MEDIA_REJECTED',
      message: 'The transcription service could not process this recording.',
    };
  }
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
