import { isAcceptedMediaFile, isTooLong, TranscribeOptionsSchema } from '@voxscribe/shared';
import { z } from 'zod';

import { maxProcessableBytes, planUpload, supportsBrowserExtraction } from '../media/plan-upload';
import { probeDuration } from '../media/probe-duration';
import { getFileTooLargeMessage, getMediaTooLongMessage, getMessageForCode } from './errorMessages';

/**
 * The form = the API's options schema from `@voxscribe/shared` + the file. The language and mode
 * rules are not repeated here: the browser and the server run the very same zod checks, so
 * they can't drift apart. The file rules mirror the API's upload checks (same messages); the size
 * limit is whatever `planUpload` can handle — larger with browser extraction than without.
 *
 * The duration limit is the server's (`GET /api/config`), so the schema is built for it; the
 * form rebuilds it when the limit arrives (react-hook-form takes a new `resolver` on render).
 *
 * The duration check is async (the browser reads the file's metadata), so the schema must be
 * parsed with `parseAsync` — `zodResolver` does that by default. A duration the browser can't
 * read passes here; the server's ffprobe check still applies.
 */
export function createTranscribeFormSchema(maxDurationSec: number) {
  return TranscribeOptionsSchema.extend({
    file: z
      .instanceof(File, { error: getMessageForCode('FILE_REQUIRED') })
      .refine(isAcceptedMediaFile, {
        error: getMessageForCode('UNSUPPORTED_MEDIA_TYPE'),
        abort: true,
      })
      .refine(
        (file) =>
          planUpload(file, { canExtractInBrowser: supportsBrowserExtraction() }).kind !==
          'too-large',
        {
          error: () => getFileTooLargeMessage(maxProcessableBytes(supportsBrowserExtraction())),
          abort: true,
        },
      )
      .refine(
        async (file) => {
          const durationSec = await probeDuration(file);
          return durationSec === undefined || !isTooLong(durationSec, maxDurationSec);
        },
        { error: getMediaTooLongMessage(maxDurationSec) },
      ),
  });
}

type TranscribeFormSchema = ReturnType<typeof createTranscribeFormSchema>;

/** What the form holds while editing (defaults not applied yet). */
export type TranscribeFormInput = z.input<TranscribeFormSchema>;
/** What a valid submit produces (`targetLang` stripped for transcripts). */
export type TranscribeFormValues = z.output<TranscribeFormSchema>;
