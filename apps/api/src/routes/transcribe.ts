import {
  isAcceptedAudioFile,
  TranscribeOptionsSchema,
  TranscribeResponseSchema,
} from '@voxscribe/shared';
import { type RequestHandler, Router } from 'express';
import multer from 'multer';

import { HttpError } from '../lib/http-error';
import { parseRequest } from '../lib/validation';
import { ProviderAbortedError } from '../providers/errors';
import type { LlmProvider } from '../providers/llm';
import type { TranscriptionProvider } from '../providers/transcription';
import { processMedia, type ProcessMediaDeps } from '../services/process-media';

export interface TranscribeRouterOptions {
  transcriptionProvider: TranscriptionProvider;
  llmProvider: LlmProvider;
  llm: ProcessMediaDeps['llm'];
  maxUploadBytes: number;
}

export function createTranscribeRouter({
  transcriptionProvider,
  llmProvider,
  llm,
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
    // The text fields of the multipart body, checked with the same schema as the browser form.
    // Before any provider call: an invalid request must not cost anything.
    const options = parseRequest(TranscribeOptionsSchema, req.body);

    // Cancel the provider calls when the client goes away, so we don't pay for an unwanted result.
    // `res` 'close' with an unfinished response means the connection dropped. Not `req` 'close':
    // since Node 16 it fires as soon as the body has been read, i.e. right after the upload.
    const controller = new AbortController();
    const abortIfUnfinished = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    res.on('close', abortIfUnfinished);

    // One log line per request. Never the transcript, the output or the file name — they may
    // contain personal data.
    const logFields = {
      mode: options.mode,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      sizeBytes: file.size,
      mimeType: file.mimetype,
    };
    const startedAt = performance.now();
    const elapsedMs = () => Math.round(performance.now() - startedAt);

    try {
      const { response, stats } = await processMedia(
        {
          file: { buffer: file.buffer, fileName: file.originalname, mimeType: file.mimetype },
          options,
          signal: controller.signal,
        },
        { transcriptionProvider, llmProvider, llm },
      );
      const body = TranscribeResponseSchema.parse(response);
      req.log.info(
        {
          processing: {
            ...logFields,
            status: 'completed',
            models: body.models,
            ...stats,
            ...(body.mode !== 'transcript' && { usage: body.usage }),
            processingMs: body.processingMs,
          },
        },
        'Transcribe request completed',
      );
      res.json(body);
    } catch (error) {
      // Once the client is gone, whatever failed is a consequence of the abort, not a server error.
      if (error instanceof ProviderAbortedError || controller.signal.aborted) {
        req.log.info(
          { processing: { ...logFields, status: 'aborted', processingMs: elapsedMs() } },
          'Transcribe request aborted by the client',
        );
        return;
      }
      req.log.info(
        { processing: { ...logFields, status: 'failed', processingMs: elapsedMs() } },
        'Transcribe request failed',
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
