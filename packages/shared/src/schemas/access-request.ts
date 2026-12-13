import { z } from 'zod';

import { LowercaseEmailSchema } from './audit';

export const ACCESS_REQUEST_NOTE_MAX = 300;

/** Control characters other than tab and line feed — nothing a person types into a note. */
// eslint-disable-next-line no-control-regex -- matching control characters is the point here
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B-\u001F\u007F]/;

/**
 * The optional note of a request, plain text: Windows line breaks become `\n`, the ends are
 * trimmed, an empty note is no note. Shown to admins as text (never as HTML), so markup is
 * harmless and allowed — "I <3 this" is a fine note; control characters are not.
 */
export const AccessRequestNoteSchema = z
  .string()
  .transform((note) => note.replaceAll('\r\n', '\n').trim())
  .pipe(
    z
      .string()
      .max(
        ACCESS_REQUEST_NOTE_MAX,
        `Keep the note to ${String(ACCESS_REQUEST_NOTE_MAX)} characters or fewer.`,
      )
      .refine((note) => !CONTROL_CHARACTERS.test(note), 'The note can only contain plain text.'),
  )
  .transform((note) => (note === '' ? undefined : note));

/** Body of `POST /api/access-requests`; the form on the "No access yet" page uses it too. */
export const AccessRequestCreateSchema = z.object({
  note: AccessRequestNoteSchema.optional(),
});

export type AccessRequestCreateInput = z.input<typeof AccessRequestCreateSchema>;
export type AccessRequestCreate = z.output<typeof AccessRequestCreateSchema>;

/** A pending request as admins see it. */
export const AccessRequestSchema = z.object({
  email: LowercaseEmailSchema,
  note: z.string().min(1).max(ACCESS_REQUEST_NOTE_MAX).optional(),
  requestedAt: z.iso.datetime(),
});

export type AccessRequest = z.infer<typeof AccessRequestSchema>;

/** `GET /api/admin/access-requests`, oldest first. */
export const AccessRequestListSchema = z.object({ requests: z.array(AccessRequestSchema) });

export type AccessRequestList = z.infer<typeof AccessRequestListSchema>;

/**
 * `GET /api/access-requests/mine` and the answer to `POST /api/access-requests`: the caller's
 * own pending request, `null` when there is none (never sent, approved or dismissed).
 */
export const MyAccessRequestSchema = z.object({
  request: z.object({ requestedAt: z.iso.datetime() }).nullable(),
});

export type MyAccessRequest = z.infer<typeof MyAccessRequestSchema>;
