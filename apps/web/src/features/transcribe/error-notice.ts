import { ApiRequestError, type ApiRequestErrorCode } from '../../api/client';
import type { AlertTone } from '../../components/ui/Alert';
import { t } from '../../i18n/t';
import { FileTooLargeError } from '../media/prepare-upload';
import { getMessageForCode, getTranscribeErrorMessage, type MessageContext } from './errorMessages';
import { QuotaExceededError } from './quota-check';

/** What went wrong, as the user sees it — decides the title, the tone and whether to retry. */
type ErrorKind =
  | 'offline'
  | 'unavailable'
  | 'busy'
  | 'quota'
  | 'rateLimited'
  | 'file'
  | 'upstream'
  | 'account'
  | 'generic';

/** A failed run, ready to show: a title that names the situation, the details, an action. */
export interface ErrorNotice {
  kind: ErrorKind;
  title: string;
  message: string;
  tone: AlertTone;
  /**
   * Whether the same request may well work a bit later (the network, a deploy, a busy queue).
   * Not for a bad file, an empty quota or a rate limit — the same click would fail again.
   */
  canRetry: boolean;
}

const kinds: Record<ErrorKind, { title: string; tone: AlertTone; canRetry: boolean }> = {
  offline: { title: t('error.offline.title'), tone: 'warning', canRetry: true },
  unavailable: { title: t('error.unavailable.title'), tone: 'warning', canRetry: true },
  busy: { title: t('error.busy.title'), tone: 'warning', canRetry: true },
  quota: { title: t('error.quota.title'), tone: 'warning', canRetry: false },
  rateLimited: { title: t('error.rateLimited.title'), tone: 'warning', canRetry: false },
  file: { title: t('error.file.title'), tone: 'error', canRetry: false },
  upstream: { title: t('error.upstream.title'), tone: 'error', canRetry: true },
  account: { title: t('error.account.title'), tone: 'error', canRetry: false },
  generic: { title: t('error.generic.title'), tone: 'error', canRetry: true },
};

/** A `Record` over the full union: a new error code has to be placed in a kind. */
const kindOfCode: Record<ApiRequestErrorCode, ErrorKind> = {
  NETWORK_ERROR: 'offline',
  SERVICE_UNAVAILABLE: 'unavailable',
  SERVER_RESTARTING: 'unavailable',
  JOB_QUEUE_FULL: 'busy',
  QUOTA_EXCEEDED: 'quota',
  RATE_LIMITED: 'rateLimited',
  BAD_REQUEST: 'file',
  FILE_REQUIRED: 'file',
  FILE_TOO_LARGE: 'file',
  UNSUPPORTED_MEDIA_TYPE: 'file',
  MEDIA_TOO_LONG: 'file',
  EXTRACTION_FAILED: 'file',
  MEDIA_REJECTED: 'file',
  UPSTREAM_ERROR: 'upstream',
  UPSTREAM_TIMEOUT: 'upstream',
  UNAUTHENTICATED: 'account',
  NOT_ALLOWED: 'account',
  CSRF_REJECTED: 'account',
  AUTH_FAILED: 'account',
  EMAIL_NOT_VERIFIED: 'account',
  ACCESS_MANAGED_IN_CONFIG: 'generic',
  VALIDATION_ERROR: 'generic',
  JOB_NOT_FOUND: 'generic',
  JOB_CANCELLED: 'generic',
  SUMMARY_NOT_AVAILABLE: 'generic',
  NOT_FOUND: 'generic',
  INTERNAL_ERROR: 'generic',
  HTTP_ERROR: 'generic',
  INVALID_RESPONSE: 'generic',
};

function notice(kind: ErrorKind, message: string): ErrorNotice {
  return { kind, message, ...kinds[kind] };
}

function kindOf(error: unknown): ErrorKind {
  if (error instanceof ApiRequestError) {
    return kindOfCode[error.code];
  }
  if (error instanceof QuotaExceededError) {
    return 'quota';
  }
  if (error instanceof FileTooLargeError) {
    return 'file';
  }
  return 'generic';
}

/** A failure in the browser or of a request (extraction, the upload, loading the job). */
export function describeTranscribeError(error: unknown, context: MessageContext = {}): ErrorNotice {
  return notice(kindOf(error), getTranscribeErrorMessage(error, context));
}

/** A job the server reported as failed (over SSE). */
export function describeJobFailure(
  code: ApiRequestErrorCode,
  context: MessageContext = {},
): ErrorNotice {
  return notice(kindOfCode[code], getMessageForCode(code, context));
}
