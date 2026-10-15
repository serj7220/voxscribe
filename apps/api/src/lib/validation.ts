import type { ValidationErrorDetail } from '@voxscribe/shared';
import type { z } from 'zod';

import { HttpError } from './http-error';

/** Flattens zod issues into the `{ field, message }` list of the API error body. */
export function toValidationDetails(error: z.ZodError): ValidationErrorDetail[] {
  return error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }));
}

/** Parses request input with a shared schema or throws a 400 `VALIDATION_ERROR` with details. */
export function parseRequest<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Some request fields are invalid.', {
      details: toValidationDetails(result.error),
    });
  }
  return result.data;
}
