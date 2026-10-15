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
  /** The file exceeds `MAX_UPLOAD_BYTES`. */
  'FILE_TOO_LARGE',
  /** The file is not a supported audio format. */
  'UNSUPPORTED_MEDIA_TYPE',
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

/** Body of every non-2xx API response. */
export const ApiErrorSchema = z.object({
  error: z.object({
    /** Clients branch on this, not on `message`. */
    code: ApiErrorCodeSchema,
    /** Human-readable description, safe to show to the user. */
    message: z.string(),
    /** Echoes the `X-Request-Id` header so a user report can be matched to server logs. */
    requestId: z.string().optional(),
    /** Present with `VALIDATION_ERROR`. */
    details: z.array(ValidationErrorDetailSchema).optional(),
  }),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;
