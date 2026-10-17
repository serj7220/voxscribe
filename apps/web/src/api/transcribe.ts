import { useMutation } from '@tanstack/react-query';
import {
  type TranscribeOptions,
  type TranscribeResponse,
  TranscribeResponseSchema,
} from '@voxscribe/shared';

import { prepareUpload } from '../features/media/prepare-upload';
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

export interface TranscribeMutationOptions {
  /** Browser extraction progress (0…1); `undefined` once it is over (or wasn't needed). */
  onExtractProgress?: (ratio: number | undefined) => void;
}

/**
 * A mutation, not a query: each call uploads a file and costs money, so it never runs on its own.
 * Video (or large audio) is converted to a small mp3 in the browser first — see `prepareUpload`.
 * (Phase 6 replaces the synchronous `/transcribe` call with a job and live progress.)
 */
export function useTranscribeMutation({ onExtractProgress }: TranscribeMutationOptions = {}) {
  return useMutation({
    mutationFn: async (request: TranscribeRequest) => {
      try {
        const { file } = await prepareUpload(request.file, {
          ...(onExtractProgress && { onExtractProgress }),
        });
        onExtractProgress?.(undefined);
        return await transcribe({ ...request, file });
      } finally {
        onExtractProgress?.(undefined);
      }
    },
  });
}
