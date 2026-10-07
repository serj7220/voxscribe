import { z } from 'zod';

/** Body of every non-2xx API response. */
export const ApiErrorSchema = z.object({
  error: z.object({
    /** Machine-readable code, e.g. `NOT_FOUND`. Clients branch on this, not on `message`. */
    code: z.string().min(1),
    /** Human-readable description, safe to show to the user. */
    message: z.string(),
    /** Echoes the `X-Request-Id` header so a user report can be matched to server logs. */
    requestId: z.string().optional(),
  }),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;
