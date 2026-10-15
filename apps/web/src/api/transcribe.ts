import { useMutation } from '@tanstack/react-query';
import {
  type TranscribeOptions,
  type TranscribeResponse,
  TranscribeResponseSchema,
} from '@voxscribe/shared';

import { apiFetch } from './client';

export type TranscribeRequest = TranscribeOptions & { file: File };

/** Sends the file and the options as multipart fields — the API validates them with the same schema. */
export function transcribe({
  file,
  sourceLang,
  mode,
  targetLang,
}: TranscribeRequest): Promise<TranscribeResponse> {
  const body = new FormData();
  body.append('file', file);
  body.append('sourceLang', sourceLang);
  body.append('mode', mode);
  // Absent in transcript mode: the shared schema strips it.
  if (targetLang !== undefined) {
    body.append('targetLang', targetLang);
  }
  return apiFetch('/transcribe', TranscribeResponseSchema, { method: 'POST', body });
}

/** A mutation, not a query: each call uploads a file and costs money, so it never runs on its own. */
export function useTranscribeMutation() {
  return useMutation({ mutationFn: transcribe });
}
