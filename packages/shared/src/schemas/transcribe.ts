import { z } from 'zod';

/** Response of `POST /api/transcribe`. */
export const TranscribeResponseSchema = z.object({
  /** The transcript. May be empty if the audio contains no speech. */
  text: z.string(),
  /** Model that produced the transcript, e.g. `gpt-4o-transcribe` (`fake` in tests and demos). */
  model: z.string().min(1),
  /** Time the provider call took on the server, in milliseconds. */
  processingMs: z.number().int().nonnegative(),
});

export type TranscribeResponse = z.infer<typeof TranscribeResponseSchema>;
