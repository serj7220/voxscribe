import {
  isAcceptedAudioFile,
  MAX_TRANSCRIPTION_BYTES,
  TranscribeOptionsSchema,
} from '@voxscribe/shared';
import { z } from 'zod';

import { getMessageForCode } from './errorMessages';

/**
 * The form = the API's options schema from `@voxscribe/shared` + the file. The language and mode
 * rules are not repeated here: the browser and the server run the very same zod checks, so
 * they can't drift apart. The file rules mirror the API's upload checks (same messages), so the
 * user gets instant feedback instead of waiting for a 25 MB upload to be rejected.
 */
export const TranscribeFormSchema = TranscribeOptionsSchema.extend({
  file: z
    .instanceof(File, { error: getMessageForCode('FILE_REQUIRED') })
    .refine(isAcceptedAudioFile, {
      error: getMessageForCode('UNSUPPORTED_MEDIA_TYPE'),
      abort: true,
    })
    .refine((file) => file.size <= MAX_TRANSCRIPTION_BYTES, {
      error: getMessageForCode('FILE_TOO_LARGE'),
    }),
});

/** What the form holds while editing (defaults not applied yet). */
export type TranscribeFormInput = z.input<typeof TranscribeFormSchema>;
/** What a valid submit produces (`targetLang` stripped for transcripts). */
export type TranscribeFormValues = z.output<typeof TranscribeFormSchema>;
