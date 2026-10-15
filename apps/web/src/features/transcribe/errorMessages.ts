import { MAX_UPLOAD_BYTES } from '@voxscribe/shared';

import { ApiRequestError, type ApiRequestErrorCode } from '../../api/client';

const MAX_UPLOAD_MB = Math.floor(MAX_UPLOAD_BYTES / (1024 * 1024));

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
