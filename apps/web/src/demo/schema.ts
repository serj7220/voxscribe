import { TranscribeResponseSchema } from '@voxscribe/shared';
import { z } from 'zod';

/**
 * One demo: a real result of the real pipeline on a public-domain recording, made once with
 * `apps/api/scripts/make-demo-fixture.ts` and shown as it came out. The recording itself is only
 * linked, never committed.
 */
export const DemoExampleSchema = z.strictObject({
  /** The URL part: `/demo/<id>`. */
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().min(1),
  description: z.string().min(1),
  /** Of the excerpt that was processed. */
  durationSec: z.number().positive(),
  recording: z.strictObject({
    /** What it is and who made it, e.g. "John F. Kennedy, Rice University, 1962 (NASA)". */
    name: z.string().min(1),
    /** The page of the recording at its source, with its licence. */
    url: z.url({ protocol: /^https$/ }),
    licence: z.string().min(1),
  }),
  result: TranscribeResponseSchema,
});

export type DemoExample = z.infer<typeof DemoExampleSchema>;
