import { useEffect, useState } from 'react';

import { probeDuration } from './probe-duration';

export type MediaDuration =
  | { status: 'none' }
  | { status: 'reading' }
  /** `sec` is `undefined` when the browser can't tell (some MKV, MediaRecorder WebM). */
  | { status: 'done'; sec: number | undefined };

/**
 * The file's length for the preview. The same cached probe as the form's duration check, so the
 * metadata is read once per file.
 */
export function useMediaDuration(file: File | undefined): MediaDuration {
  // Keyed by the file: an answer for a previous file is never shown for the current one.
  const [result, setResult] = useState<{ file: File; sec: number | undefined }>();

  useEffect(() => {
    if (file === undefined) {
      return;
    }
    let current = true;
    void probeDuration(file).then((sec) => {
      if (current) {
        setResult({ file, sec });
      }
    });
    return () => {
      current = false;
    };
  }, [file]);

  if (file === undefined) {
    return { status: 'none' };
  }
  return result?.file === file ? { status: 'done', sec: result.sec } : { status: 'reading' };
}
