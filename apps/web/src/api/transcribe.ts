import { useMutation } from '@tanstack/react-query';
import { type TranscribeResponse, TranscribeResponseSchema } from '@voxscribe/shared';

import { apiFetch } from './client';

export function transcribe(file: File): Promise<TranscribeResponse> {
  const body = new FormData();
  body.append('file', file);
  return apiFetch('/transcribe', TranscribeResponseSchema, { method: 'POST', body });
}

/** A mutation, not a query: each call uploads a file and costs money, so it never runs on its own. */
export function useTranscribeMutation() {
  return useMutation({ mutationFn: transcribe });
}
