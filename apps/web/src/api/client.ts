import { ApiErrorSchema } from '@voxscribe/shared';
import type { z } from 'zod';

/**
 * Thrown for every failed API call. Named `ApiRequestError` rather than `ApiError`, which is
 * already the shared type of the error response body.
 */
export class ApiRequestError extends Error {
  override readonly name = 'ApiRequestError';

  constructor(
    readonly status: number,
    /** `code` from the ApiError body, or a client-side code when there was no valid body. */
    readonly code: string,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

/**
 * Calls `/api{path}` and validates the response with `schema`, so components only ever see data
 * that matches the shared contract. Errors are normalised to `ApiRequestError`.
 */
export async function apiFetch<TSchema extends z.ZodType>(
  path: string,
  schema: TSchema,
  init?: RequestInit,
): Promise<z.output<TSchema>> {
  const response = await fetch(`/api${path}`, init);
  // A body that isn't JSON (e.g. a proxy error page) is treated as missing.
  const body: unknown = await response.json().catch(() => undefined);

  if (!response.ok) {
    const apiError = ApiErrorSchema.safeParse(body);
    if (apiError.success) {
      const { code, message, requestId } = apiError.data.error;
      throw new ApiRequestError(response.status, code, message, requestId);
    }
    throw new ApiRequestError(
      response.status,
      'HTTP_ERROR',
      `Request failed with status ${response.status}`,
    );
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ApiRequestError(
      response.status,
      'INVALID_RESPONSE',
      'Unexpected response from the API',
    );
  }
  return result.data;
}
