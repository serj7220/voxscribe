import { z } from 'zod';

/**
 * Every machine-readable error code the API can return. A closed list rather than `string`:
 * web and api are built and deployed together, so the client can map every code to a message
 * and TypeScript flags a code that has no message.
 */
export const API_ERROR_CODES = [
  /** Malformed request, e.g. a multipart body with an unexpected field. */
  'BAD_REQUEST',
  /** Request fields failed schema validation; the body lists them in `details`. */
  'VALIDATION_ERROR',
  /** The upload request has no file. */
  'FILE_REQUIRED',
  /** The file exceeds the upload size limit. */
  'FILE_TOO_LARGE',
  /** The file is not a supported audio or video format. */
  'UNSUPPORTED_MEDIA_TYPE',
  /** The recording is longer than `MAX_MEDIA_DURATION_SEC` (HTTP 413). */
  'MEDIA_TOO_LONG',
  /** ffmpeg could not read the file or extract its audio (HTTP 422). */
  'EXTRACTION_FAILED',
  /** No job with this id — never existed, or removed after its TTL (HTTP 404). */
  'JOB_NOT_FOUND',
  /** Too many jobs are waiting; the client should retry later (HTTP 503). */
  'JOB_QUEUE_FULL',
  /**
   * The server is restarting (a deploy): new jobs are refused with HTTP 503, and a job still
   * running when the shutdown grace period ends fails with this code. Retry in a minute.
   */
  'SERVER_RESTARTING',
  /** The job was cancelled by the user. Not an HTTP response: the `error` of a cancelled job. */
  'JOB_CANCELLED',
  /**
   * The transcription provider refused this recording (its own 4xx, e.g. a length or format it
   * doesn't accept) — retrying the same file won't help (HTTP 422).
   */
  'MEDIA_REJECTED',
  /**
   * No summary for this job: it hasn't completed, or its result already is a summary (HTTP 409).
   */
  'SUMMARY_NOT_AVAILABLE',
  /** Nobody is signed in, or the session has expired (HTTP 401). */
  'UNAUTHENTICATED',
  /** Signed in, but not on the allowlist — or not an admin for an admin route (HTTP 403). */
  'NOT_ALLOWED',
  /**
   * The email is on the allowlist through the server's config (`ALLOWED_EMAILS`), not the admin
   * page, so the admin page can't remove it (HTTP 409).
   */
  'ACCESS_MANAGED_IN_CONFIG',
  /** A state-changing request came from another origin (HTTP 403). */
  'CSRF_REJECTED',
  /**
   * The user's daily minutes or the server-wide daily cap are used up: HTTP 429 when creating a
   * job, or the `error` of a job whose recording is longer than the minutes left.
   */
  'QUOTA_EXCEEDED',
  /** Too many requests in a short time; the client should slow down (HTTP 429). */
  'RATE_LIMITED',
  /**
   * Sign-in failed: the provider returned an error, the login expired or was tampered with, or the
   * provider sent no email. Usually not a JSON response but `/login?error=AUTH_FAILED`.
   */
  'AUTH_FAILED',
  /**
   * Signed in at the provider with an email that isn't verified yet (a new email/password account
   * before its confirmation link): no session. `/login?error=EMAIL_NOT_VERIFIED`.
   */
  'EMAIL_NOT_VERIFIED',
  /** The AI provider returned an error or could not be reached. */
  'UPSTREAM_ERROR',
  /** The AI provider did not answer in time. */
  'UPSTREAM_TIMEOUT',
  'NOT_FOUND',
  'INTERNAL_ERROR',
] as const;

export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

/** One invalid request field. A flat list, not zod's issue tree: the client renders it as-is. */
export const ValidationErrorDetailSchema = z.object({
  /** Dotted path of the field, e.g. `targetLang`; empty for an error about the whole request. */
  field: z.string(),
  message: z.string(),
});

export type ValidationErrorDetail = z.infer<typeof ValidationErrorDetailSchema>;

/** The error itself, without the envelope; also used as the `error` of a failed job. */
export const ApiErrorBodySchema = z.object({
  /** Clients branch on this, not on `message`. */
  code: ApiErrorCodeSchema,
  /** Human-readable description, safe to show to the user. */
  message: z.string(),
  /** Echoes the `X-Request-Id` header so a user report can be matched to server logs. */
  requestId: z.string().optional(),
  /** Present with `VALIDATION_ERROR`. */
  details: z.array(ValidationErrorDetailSchema).optional(),
});

export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

/** Body of every non-2xx API response. */
export const ApiErrorSchema = z.object({ error: ApiErrorBodySchema });

export type ApiError = z.infer<typeof ApiErrorSchema>;
