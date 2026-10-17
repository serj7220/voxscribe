import { type ApiErrorCode, ApiErrorSchema } from '@voxscribe/shared';
import type { z } from 'zod';

/** Codes from the API plus the ones the client assigns when there is no valid ApiError body. */
export type ApiRequestErrorCode =
  ApiErrorCode | 'HTTP_ERROR' | 'INVALID_RESPONSE' | 'NETWORK_ERROR';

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
  ) {
    super(message);
  }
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
  return parseApiResponse(response.status, body, schema);
}

/**
 * Turns a finished response into data or an `ApiRequestError` — shared by `apiFetch` and the
 * XHR upload, so both report errors the same way.
 */
export function parseApiResponse<TSchema extends z.ZodType>(
  status: number,
  body: unknown,
  schema: TSchema,
): z.output<TSchema> {
  if (status < 200 || status >= 300) {
    const apiError = ApiErrorSchema.safeParse(body);
    if (apiError.success) {
      const { code, message, requestId } = apiError.data.error;
      throw new ApiRequestError(status, code, message, requestId);
    }
    throw new ApiRequestError(status, 'HTTP_ERROR', `Request failed with status ${status}`);
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ApiRequestError(status, 'INVALID_RESPONSE', 'Unexpected response from the API');
  }
  return result.data;
}
