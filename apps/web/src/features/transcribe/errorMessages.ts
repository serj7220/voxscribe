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
  return t('error.fileTooLarge', { megabytes: Math.floor(maxBytes / (1024 * 1024)) });
}

/** The duration limit is the server's (`GET /api/config`), so the message takes it. */
export function getMediaTooLongMessage(maxDurationSec: number): string {
  return t('error.mediaTooLong', { limit: describeDurationLimit(maxDurationSec) });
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
      ? t('error.quota.resetUtc')
      : t('error.quota.resetAt', { time: formatResetTime(resetsAt) });
  if (refused?.durationSec !== undefined && refused.remainingMin > 0) {
    return t('error.quota.tooLong', {
      duration: formatMinutes(Math.ceil(refused.durationSec / 6) / 10),
      remaining: formatMinutes(refused.remainingMin),
      reset,
    });
  }
  return t('error.quota.usedUp', { reset });
}

/** What some messages depend on. */
export interface MessageContext {
  /** The server's duration limit; the shared hard limit when unknown. */
  maxDurationSec?: number | undefined;
  /** When today's quota resets (`/api/me`), for `QUOTA_EXCEEDED`. */
  quotaResetsAt?: string | undefined;
}

/** Codes whose message takes a limit or a time; the rest are plain `apiError.<CODE>` entries. */
type CodeWithParams = 'FILE_TOO_LARGE' | 'MEDIA_TOO_LONG' | 'QUOTA_EXCEEDED';

/**
 * One message per code, looked up by the code itself: the key `apiError.<CODE>` must exist for
 * every code of the union, so TypeScript flags a new API error code that has no message yet.
 */
function defaultMessage(code: ApiRequestErrorCode): string {
  switch (code) {
    // From the API: the upload is over what the server accepts.
    case 'FILE_TOO_LARGE': {
      return getFileTooLargeMessage(MAX_SERVER_UPLOAD_BYTES);
    }
    // The default; `getMessageForCode` names the server's own limit when it is known.
    case 'MEDIA_TOO_LONG': {
      return getMediaTooLongMessage(MAX_MEDIA_DURATION_SEC);
    }
    // The default; `getMessageForCode` names the local reset time when it is known.
    case 'QUOTA_EXCEEDED': {
      return getQuotaExceededMessage(undefined);
    }
    default: {
      return plainMessage(code);
    }
  }
}

function plainMessage(code: Exclude<ApiRequestErrorCode, CodeWithParams>): string {
  return t(`apiError.${code}`);
}

/** "Try again in 3 minutes" from the server's `Retry-After`. */
export function getRateLimitedMessage(retryAfterSec: number | undefined): string {
  if (retryAfterSec === undefined) {
    return plainMessage('RATE_LIMITED');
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
  return defaultMessage(code);
}

/**
 * The summary is a request on a finished result, so a few codes mean something else here: the
 * job is gone after its TTL (or a restart), and "upstream" is the LLM, not transcription.
 */
const summaryMessages: Partial<Record<ApiRequestErrorCode, () => string>> = {
  JOB_NOT_FOUND: () => t('summaryError.JOB_NOT_FOUND'),
  UPSTREAM_ERROR: () => t('summaryError.UPSTREAM_ERROR'),
  UPSTREAM_TIMEOUT: () => t('summaryError.UPSTREAM_TIMEOUT'),
};

export function getSummaryErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return summaryMessages[error.code]?.() ?? defaultMessage(error.code);
  }
  return plainMessage('INTERNAL_ERROR');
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
  return plainMessage('INTERNAL_ERROR');
}
