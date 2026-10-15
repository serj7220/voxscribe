import { isAcceptedAudioFile, TranscribeResponseSchema } from '@voxscribe/shared';
import { type RequestHandler, Router } from 'express';
import multer from 'multer';

import { HttpError } from '../lib/http-error';
import { ProviderAbortedError } from '../providers/errors';
import type { TranscriptionProvider } from '../providers/transcription';

export interface TranscribeRouterOptions {
  transcriptionProvider: TranscriptionProvider;
  maxUploadBytes: number;
}

export function createTranscribeRouter({
  transcriptionProvider,
  maxUploadBytes,
}: TranscribeRouterOptions): Router {
  const router = Router();
  const parseUpload = createUploadParser(maxUploadBytes);

  router.post('/transcribe', parseUpload, async (req, res) => {
    const { file } = req;
    if (!file) {
      throw new HttpError(
        400,
        'FILE_REQUIRED',
        'No file uploaded. Send the audio in the "file" field.',
      );
    }
    if (!isAcceptedAudioFile({ name: file.originalname, type: file.mimetype })) {
      throw new HttpError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Unsupported file type. Upload an MP3, WAV, M4A, WebM, OGG or FLAC audio file.',
      );
    }

    // Cancel the provider call when the client goes away, so we don't pay for an unwanted result.
    // `res` 'close' with an unfinished response means the connection dropped. Not `req` 'close':
    // since Node 16 it fires as soon as the body has been read, i.e. right after the upload.
    const controller = new AbortController();
    const abortIfUnfinished = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    res.on('close', abortIfUnfinished);

    // Never log the transcript or the file name — both may contain personal data.
    const logFields = {
      sizeBytes: file.size,
      mimeType: file.mimetype,
      model: transcriptionProvider.model,
    };
    const startedAt = performance.now();
    const elapsedMs = () => Math.round(performance.now() - startedAt);

    try {
      const { text } = await transcriptionProvider.transcribe({
        buffer: file.buffer,
        fileName: file.originalname,
        mimeType: file.mimetype,
        signal: controller.signal,
      });
      // Transcript mode only until the options are parsed from the request (M2 Phase 4).
      const body = TranscribeResponseSchema.parse({
        mode: 'transcript',
        sourceLang: 'auto',
        transcript: text,
        models: { transcription: transcriptionProvider.model },
        processingMs: elapsedMs(),
      });
      req.log.info(
        { transcription: { ...logFields, processingMs: body.processingMs, status: 'completed' } },
        'Transcription completed',
      );
      res.json(body);
    } catch (error) {
      if (error instanceof ProviderAbortedError) {
        // Nobody is listening for a response any more; this is not a server error.
        req.log.info(
          { transcription: { ...logFields, processingMs: elapsedMs(), status: 'aborted' } },
          'Transcription aborted by the client',
        );
        return;
      }
      req.log.info(
        { transcription: { ...logFields, processingMs: elapsedMs(), status: 'failed' } },
        'Transcription failed',
      );
      throw error;
    } finally {
      res.off('close', abortIfUnfinished);
    }
  });

  return router;
}

/**
 * multer in memory (fine for M1's 25 MB synchronous requests; M3 moves to disk/streaming),
 * one file in the `file` field. Parse errors are translated to `HttpError` here, because only
 * here we know they came from the upload: malformed multipart surfaces as a plain `Error`
 * from busboy, indistinguishable from a bug once it reaches the error handler.
 */
function createUploadParser(maxUploadBytes: number): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes, files: 1 },
  }).single('file');

  return (req, res, next) => {
    upload(req, res, (error: unknown) => {
      next(error ? toUploadError(error, maxUploadBytes) : undefined);
    });
  };
}

function toUploadError(error: unknown, maxUploadBytes: number): HttpError {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    const maxMb = Math.floor(maxUploadBytes / (1024 * 1024));
    return new HttpError(413, 'FILE_TOO_LARGE', `File is too large. The limit is ${maxMb} MB.`, {
      cause: error,
    });
  }
  return new HttpError(400, 'BAD_REQUEST', 'Malformed upload request.', { cause: error });
}
