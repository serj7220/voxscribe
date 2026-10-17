import { extractAudio } from './extract-audio';
import { planUpload, supportsBrowserExtraction } from './plan-upload';

/** Neither the browser nor the server can take the file; nothing was uploaded. */
export class FileTooLargeError extends Error {
  override readonly name = 'FileTooLargeError';
}

export interface PreparedUpload {
  /** What to upload: the original file or the mp3 extracted here. */
  file: File;
  extractedInBrowser: boolean;
}

export interface PrepareUploadOptions {
  /** Called once when browser extraction starts, then with its progress (0…1). */
  onExtractProgress?: (ratio: number) => void;
  signal?: AbortSignal;
  /** Tests and the "server fallback" check switch browser extraction off. */
  canExtractInBrowser?: boolean;
}

/**
 * Applies `planUpload`: extracts the audio in the browser when that saves uploading a big file,
 * and falls back to uploading the original (the server extracts it) when extraction fails.
 * An abort is rethrown as is — it is never a reason to fall back.
 */
export async function prepareUpload(
  file: File,
  {
    onExtractProgress,
    signal,
    canExtractInBrowser = supportsBrowserExtraction(),
  }: PrepareUploadOptions = {},
): Promise<PreparedUpload> {
  const plan = planUpload(file, { canExtractInBrowser });

  switch (plan.kind) {
    case 'upload-as-is':
    case 'upload-original': {
      return { file, extractedInBrowser: false };
    }
    case 'too-large': {
      throw new FileTooLargeError('The file is too large to process');
    }
    case 'extract': {
      onExtractProgress?.(0);
      try {
        const audio = await extractAudio(file, {
          ...(onExtractProgress && { onProgress: onExtractProgress }),
          ...(signal && { signal }),
        });
        return { file: audio, extractedInBrowser: true };
      } catch (error) {
        if (signal?.aborted) {
          throw error;
        }
        if (plan.fallback === 'too-large') {
          throw new FileTooLargeError('The file is too large to process', { cause: error });
        }
        // Unsupported codec, out of memory, a blocked worker… the server's ffmpeg may still cope.
        console.warn('Browser audio extraction failed, uploading the original file', error);
        return { file, extractedInBrowser: false };
      }
    }
  }
}
