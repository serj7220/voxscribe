import { type ApiErrorCode, ApiErrorSchema } from '@voxscribe/shared';
import type { z } from 'zod';

/** Codes from the API plus the ones the client assigns when there is no valid ApiError body. */
export type ApiRequestErrorCode =
  ApiErrorCode | 'HTTP_ERROR' | 'INVALID_RESPONSE' | 'NETWORK_ERROR' | 'SERVICE_UNAVAILABLE';

/**
 * A 502/503/504 without our error body comes from the proxy in front of the API (Caddy, the
 * Cloudflare tunnel): the API is down for a moment, usually restarting during a deploy.
 */
const PROXY_UNAVAILABLE_STATUSES = new Set([502, 503, 504]);

/** What a failed response may say besides its body. */
export interface ResponseMeta {
  /** The `Retry-After` header (the rate limiter sends it), as received. */
  retryAfter?: string | null | undefined;
}

/**
 * Thrown for every failed API call. Named `ApiRequestError` rather than `ApiError`, which is
 * already the shared type of the error response body.
 */
export class ApiRequestError extends Error {
  override readonly name = 'ApiRequestError';

  constructor(
    /** HTTP status, or `0` when no response arrived. */
    readonly status: number,
    readonly code: ApiRequestErrorCode,
    message: string,
    readonly requestId?: string,
    /** Seconds to wait before trying again, from `Retry-After` (e.g. after `RATE_LIMITED`). */
    readonly retryAfterSec?: number,
  ) {
    super(message);
  }
}

/** `Retry-After` in its seconds form; the date form isn't used by our API. */
export function parseRetryAfter(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || !/^\d+$/.test(value.trim())) {
    return undefined;
  }
  return Number(value.trim());
}

/**
 * Calls `/api{path}` and validates the response with `schema`, so components only ever see data
 * that matches the shared contract. Errors are normalised to `ApiRequestError`.
 *
 * `FormData` bodies are passed through as is: the browser sets `Content-Type` with the
 * multipart boundary itself, so it must not be set manually.
 */
export async function apiFetch<TSchema extends z.ZodType>(
  path: string,
  schema: TSchema,
  init?: RequestInit,
): Promise<z.output<TSchema>> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch (error) {
    // A cancelled request (e.g. TanStack Query aborting a stale query) is not a network failure.
    if (init?.signal?.aborted) {
      throw error;
    }
    throw new ApiRequestError(0, 'NETWORK_ERROR', 'Could not reach the server');
  }

  // A body that isn't JSON (e.g. a proxy error page) is treated as missing.
  const body: unknown = await response.json().catch(() => undefined);
  return parseApiResponse(response.status, body, schema, {
    retryAfter: response.headers.get('Retry-After'),
  });
}

/**
 * Turns a finished response into data or an `ApiRequestError` — shared by `apiFetch` and the
 * XHR upload, so both report errors the same way.
 */
export function parseApiResponse<TSchema extends z.ZodType>(
  status: number,
  body: unknown,
  schema: TSchema,
  { retryAfter }: ResponseMeta = {},
): z.output<TSchema> {
  if (status < 200 || status >= 300) {
    const retryAfterSec = parseRetryAfter(retryAfter);
    const apiError = ApiErrorSchema.safeParse(body);
    if (apiError.success) {
      const { code, message, requestId } = apiError.data.error;
      throw new ApiRequestError(status, code, message, requestId, retryAfterSec);
    }
    if (PROXY_UNAVAILABLE_STATUSES.has(status)) {
      throw new ApiRequestError(
        status,
        'SERVICE_UNAVAILABLE',
        `The API is unavailable (status ${status})`,
        undefined,
        retryAfterSec,
      );
    }
    throw new ApiRequestError(status, 'HTTP_ERROR', `Request failed with status ${status}`);
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ApiRequestError(status, 'INVALID_RESPONSE', 'Unexpected response from the API');
  }
  return result.data;
}
