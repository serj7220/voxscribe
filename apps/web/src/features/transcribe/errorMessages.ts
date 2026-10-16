import { MAX_MEDIA_DURATION_SEC, MAX_TRANSCRIPTION_BYTES } from '@voxscribe/shared';

import { ApiRequestError, type ApiRequestErrorCode } from '../../api/client';

const MAX_UPLOAD_MB = Math.floor(MAX_TRANSCRIPTION_BYTES / (1024 * 1024));
const MAX_DURATION_MIN = Math.floor(MAX_MEDIA_DURATION_SEC / 60);

/**
 * One message per code. A `Record` over the full union makes TypeScript flag a new API error
 * code that has no message yet. English for now; i18n is M7.
 */
const messages: Record<ApiRequestErrorCode, string> = {
  BAD_REQUEST: 'The upload could not be read. Please try again.',
  VALIDATION_ERROR: 'Some of the options are invalid. Check the form and try again.',
  FILE_REQUIRED: 'Please choose an audio file first.',
  FILE_TOO_LARGE: `The file is too large. The limit is ${MAX_UPLOAD_MB} MB.`,
  UNSUPPORTED_MEDIA_TYPE:
    'This file type is not supported. Choose an MP3, WAV, M4A, WebM, OGG or FLAC file.',
  MEDIA_TOO_LONG: `The recording is too long. The limit is ${MAX_DURATION_MIN} minutes.`,
  EXTRACTION_FAILED: 'Could not read the audio from this file. It may be damaged.',
  JOB_NOT_FOUND: 'This job no longer exists. Please upload the file again.',
  JOB_QUEUE_FULL: 'The server is busy right now. Please try again in a few minutes.',
  JOB_CANCELLED: 'The job was cancelled.',
  UPSTREAM_ERROR: 'The transcription service is having trouble. Please try again in a few minutes.',
  UPSTREAM_TIMEOUT: 'Transcription took too long. Try a shorter recording.',
  NOT_FOUND: 'Something went wrong. Please try again.',
  INTERNAL_ERROR: 'Something went wrong on our side. Please try again.',
  HTTP_ERROR: 'Something went wrong. Please try again.',
  INVALID_RESPONSE: 'The server sent an unexpected response. Please try again.',
  NETWORK_ERROR: 'Could not reach the server. Check your connection and try again.',
};

export function getMessageForCode(code: ApiRequestErrorCode): string {
  return messages[code];
}

export function getTranscribeErrorMessage(error: unknown): string {
  return error instanceof ApiRequestError ? messages[error.code] : messages.INTERNAL_ERROR;
}
