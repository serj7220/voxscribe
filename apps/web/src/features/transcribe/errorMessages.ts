import {
  describeDurationLimit,
  MAX_MEDIA_DURATION_SEC,
  MAX_SERVER_UPLOAD_BYTES,
} from '@voxscribe/shared';

import { ApiRequestError, type ApiRequestErrorCode } from '../../api/client';
import { t } from '../../i18n/t';
import { formatMinutes, formatResetTime } from '../auth/quota';
import { FileTooLargeError } from '../media/prepare-upload';
import { QuotaExceededError } from './quota-check';

/** The size limit depends on the path (browser extraction or not), so the message takes it. */
export function getFileTooLargeMessage(maxBytes: number): string {
  return `The file is too large. The limit is ${Math.floor(maxBytes / (1024 * 1024))} MB.`;
}

/** The duration limit is the server's (`GET /api/config`), so the message takes it. */
export function getMediaTooLongMessage(maxDurationSec: number): string {
  return `The recording is too long. The limit is ${describeDurationLimit(maxDurationSec)}.`;
}

/**
 * Out of minutes. The reset time comes from `/api/me` and is shown in the user's own time zone;
 * without it, the server's rule (midnight UTC). The browser's own check also knows the numbers.
 */
export function getQuotaExceededMessage(
  resetsAt: string | undefined,
  refused?: { remainingMin: number; durationSec: number | undefined },
): string {
  const reset =
    resetsAt === undefined
      ? 'Minutes reset at midnight UTC.'
      : `Minutes reset at ${formatResetTime(resetsAt)}.`;
  if (refused?.durationSec !== undefined && refused.remainingMin > 0) {
    const durationMin = formatMinutes(Math.ceil(refused.durationSec / 6) / 10);
    return `This recording is ${durationMin} min, and you have ${formatMinutes(refused.remainingMin)} min left today. ${reset}`;
  }
  return `You have used up your minutes for today. ${reset}`;
}

/** What some messages depend on. */
export interface MessageContext {
  /** The server's duration limit; the shared hard limit when unknown. */
  maxDurationSec?: number | undefined;
  /** When today's quota resets (`/api/me`), for `QUOTA_EXCEEDED`. */
  quotaResetsAt?: string | undefined;
}

/**
 * One message per code. A `Record` over the full union makes TypeScript flag a new API error
 * code that has no message yet. English for now; i18n is M7.
 */
const messages: Record<ApiRequestErrorCode, string> = {
  BAD_REQUEST: 'The upload could not be read. Please try again.',
  VALIDATION_ERROR: 'Some of the options are invalid. Check the form and try again.',
  FILE_REQUIRED: 'Please choose an audio or video file first.',
  // From the API: the upload is over what the server accepts.
  FILE_TOO_LARGE: getFileTooLargeMessage(MAX_SERVER_UPLOAD_BYTES),
  UNSUPPORTED_MEDIA_TYPE:
    'This file type is not supported. Choose an audio file (MP3, WAV, M4A, WebM, OGG, FLAC) or a video (MP4, MOV, WebM, MKV).',
  // The default; `getMessageForCode` names the server's own limit when it is known.
  MEDIA_TOO_LONG: getMediaTooLongMessage(MAX_MEDIA_DURATION_SEC),
  EXTRACTION_FAILED: 'Could not read the audio from this file. It may be damaged.',
  JOB_NOT_FOUND: 'This job no longer exists. Please upload the file again.',
  JOB_QUEUE_FULL: 'The server is busy right now. Please try again in a few minutes.',
  // A deploy: a new job is refused, or a running one was cut off by it.
  SERVER_RESTARTING:
    'VoxScribe is restarting for an update. Please upload the file again in a minute.',
  JOB_CANCELLED: 'The job was cancelled.',
  MEDIA_REJECTED:
    'The transcription service could not process this recording. Try another file or format.',
  SUMMARY_NOT_AVAILABLE: 'A summary is not available for this result.',
  UNAUTHENTICATED: 'Your session has expired. Please sign in again.',
  NOT_ALLOWED: 'Your account does not have access to VoxScribe.',
  ACCESS_MANAGED_IN_CONFIG:
    'This email is managed in the server configuration and can only be changed there.',
  CSRF_REJECTED: 'The request was blocked for security reasons. Reload the page and try again.',
  // The default; `getMessageForCode` names the local reset time when it is known.
  QUOTA_EXCEEDED: getQuotaExceededMessage(undefined),
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  AUTH_FAILED: 'Sign-in failed. Please try again.',
  // No IdP name: swapping the IdP must not need a code change.
  EMAIL_NOT_VERIFIED:
    'Confirm your email first: open the link in the verification email we sent you, then sign in again.',
  UPSTREAM_ERROR: 'The transcription service is having trouble. Please try again in a few minutes.',
  UPSTREAM_TIMEOUT: 'Transcription took too long. Try a shorter recording.',
  NOT_FOUND: 'Something went wrong. Please try again.',
  INTERNAL_ERROR: 'Something went wrong on our side. Please try again.',
  HTTP_ERROR: 'Something went wrong. Please try again.',
  INVALID_RESPONSE: 'The server sent an unexpected response. Please try again.',
  NETWORK_ERROR: 'Could not reach the server. Check your connection and try again.',
  SERVICE_UNAVAILABLE: t('error.serviceUnavailable'),
};

/** "Try again in 3 minutes" from the server's `Retry-After`. */
export function getRateLimitedMessage(retryAfterSec: number | undefined): string {
  if (retryAfterSec === undefined) {
    return messages.RATE_LIMITED;
  }
  return retryAfterSec <= 60
    ? t('error.rateLimited.inAMinute')
    : t('error.rateLimited.inMinutes', { minutes: Math.ceil(retryAfterSec / 60) });
}

export function getMessageForCode(
  code: ApiRequestErrorCode,
  { maxDurationSec, quotaResetsAt }: MessageContext = {},
): string {
  if (code === 'MEDIA_TOO_LONG' && maxDurationSec !== undefined) {
    return getMediaTooLongMessage(maxDurationSec);
  }
  if (code === 'QUOTA_EXCEEDED') {
    return getQuotaExceededMessage(quotaResetsAt);
  }
  return messages[code];
}

/**
 * The summary is a request on a finished result, so a few codes mean something else here: the
 * job is gone after its TTL (or a restart), and "upstream" is the LLM, not transcription.
 */
const summaryMessages: Partial<Record<ApiRequestErrorCode, string>> = {
  JOB_NOT_FOUND:
    'This result is no longer on the server — results are kept for a limited time. Upload the file again to get a summary.',
  UPSTREAM_ERROR: 'The summary service is having trouble. Please try again in a few minutes.',
  UPSTREAM_TIMEOUT: 'The summary took too long. Please try again.',
};

export function getSummaryErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return summaryMessages[error.code] ?? messages[error.code];
  }
  return messages.INTERNAL_ERROR;
}

export function getTranscribeErrorMessage(error: unknown, context: MessageContext = {}): string {
  if (error instanceof ApiRequestError) {
    return error.code === 'RATE_LIMITED'
      ? getRateLimitedMessage(error.retryAfterSec)
      : getMessageForCode(error.code, context);
  }
  // Raised in the browser before anything is uploaded.
  if (error instanceof FileTooLargeError) {
    return getFileTooLargeMessage(error.maxBytes);
  }
  if (error instanceof QuotaExceededError) {
    return getQuotaExceededMessage(context.quotaResetsAt, error);
  }
  return messages.INTERNAL_ERROR;
}
