import {
  canTranscribeAsIs,
  MAX_CLIENT_VIDEO_BYTES,
  MAX_SERVER_UPLOAD_BYTES,
} from '@voxscribe/shared';

/**
 * What the browser does with a chosen file before uploading it:
 * - `upload-as-is` — small audio, nothing to do;
 * - `extract` — convert to a small mp3 here; if that fails, `fallback` says whether the original
 *   may still go to the server (which extracts it) or the file can't be processed at all;
 * - `upload-original` — the browser can't extract, the server will;
 * - `too-large` — neither the browser nor the server can take it; nothing is uploaded.
 */
export type UploadPlan =
  | { kind: 'upload-as-is' }
  | { kind: 'extract'; fallback: 'upload-original' | 'too-large' }
  | { kind: 'upload-original' }
  | { kind: 'too-large' };

export interface PlanUploadOptions {
  /** False when the browser lacks WebAssembly/Workers, or extraction is switched off for a test run. */
  canExtractInBrowser: boolean;
}

/** Browser-first: extraction here saves uploading a big video; the server is the fallback. */
export function planUpload(file: File, { canExtractInBrowser }: PlanUploadOptions): UploadPlan {
  if (canTranscribeAsIs(file)) {
    return { kind: 'upload-as-is' };
  }
  const serverCanTakeIt = file.size <= MAX_SERVER_UPLOAD_BYTES;
  if (canExtractInBrowser && file.size <= MAX_CLIENT_VIDEO_BYTES) {
    return { kind: 'extract', fallback: serverCanTakeIt ? 'upload-original' : 'too-large' };
  }
  return serverCanTakeIt ? { kind: 'upload-original' } : { kind: 'too-large' };
}

/**
 * The largest file `planUpload` accepts: with browser extraction the browser's limit, otherwise
 * what the server takes. Shown to the user, so the message names the limit that applies.
 */
export function maxProcessableBytes(canExtractInBrowser: boolean): number {
  return canExtractInBrowser ? MAX_CLIENT_VIDEO_BYTES : MAX_SERVER_UPLOAD_BYTES;
}

/**
 * Whether this browser can run ffmpeg.wasm at all (the single-threaded core needs only these).
 * In development `?extraction=server` turns it off, to try the server fallback on purpose.
 */
export function supportsBrowserExtraction(): boolean {
  if (
    import.meta.env.DEV &&
    new URLSearchParams(window.location.search).get('extraction') === 'server'
  ) {
    return false;
  }
  return typeof WebAssembly === 'object' && typeof Worker === 'function';
}
