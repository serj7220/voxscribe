import { isAcceptedMediaFile, TranscribeOptionsSchema } from '@voxscribe/shared';
import { z } from 'zod';

import { maxProcessableBytes, planUpload, supportsBrowserExtraction } from '../media/plan-upload';
import { getFileTooLargeMessage, getMessageForCode } from './errorMessages';

/**
 * The form = the API's options schema from `@voxscribe/shared` + the file. The language and mode
 * rules are not repeated here: the browser and the server run the very same zod checks, so
 * they can't drift apart. The file rules mirror the API's upload checks (same messages); the size
 * limit is whatever `planUpload` can handle — larger with browser extraction than without.
 */
export const TranscribeFormSchema = TranscribeOptionsSchema.extend({
  file: z
    .instanceof(File, { error: getMessageForCode('FILE_REQUIRED') })
    .refine(isAcceptedMediaFile, {
      error: getMessageForCode('UNSUPPORTED_MEDIA_TYPE'),
      abort: true,
    })
    .refine(
      (file) =>
        planUpload(file, { canExtractInBrowser: supportsBrowserExtraction() }).kind !== 'too-large',
      {
        error: () => getFileTooLargeMessage(maxProcessableBytes(supportsBrowserExtraction())),
      },
    ),
});

/** What the form holds while editing (defaults not applied yet). */
export type TranscribeFormInput = z.input<typeof TranscribeFormSchema>;
/** What a valid submit produces (`targetLang` stripped for transcripts). */
export type TranscribeFormValues = z.output<typeof TranscribeFormSchema>;
