import type { LanguageCode } from '@voxscribe/shared';

import type { TranscriptionProvider } from '../providers/transcription';
import { takeTail } from '../text/take-tail';

/**
 * How much of the previous segment's transcript goes into the next request's `prompt`. OpenAI
 * reads only the end of a long prompt anyway; a few sentences carry the names and the topic.
 */
const PROMPT_CONTEXT_CHARS = 500;

export interface AudioSegment {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}

export interface TranscribeSegmentsInput {
  /** One file, or the segments of a long recording in order. */
  segments: AudioSegment[];
  language?: LanguageCode;
  signal?: AbortSignal;
  /**
   * Called with `(0, total)` before the first segment and after every transcribed one. Not
   * called for a single file — one request has no steps to show.
   */
  onProgress?: (done: number, total: number) => void;
}

export interface TranscribeSegmentsResult {
  text: string;
  /** Requests made — one per segment. */
  calls: number;
}

/**
 * Transcribes the segments one after another and joins the texts. Sequential on purpose: each
 * request gets the end of the previous transcript as its `prompt`, which keeps names and a word
 * cut in half consistent across the cut (ADR-0006).
 */
export async function transcribeSegments(
  { segments, language, signal, onProgress }: TranscribeSegmentsInput,
  { transcriptionProvider }: { transcriptionProvider: TranscriptionProvider },
): Promise<TranscribeSegmentsResult> {
  const reportProgress = segments.length > 1 ? onProgress : undefined;
  reportProgress?.(0, segments.length);

  const texts: string[] = [];
  for (const [index, segment] of segments.entries()) {
    // The last segment with speech: a silent one in between carries no context.
    const previous = takeTail(texts.findLast(Boolean) ?? '', PROMPT_CONTEXT_CHARS);
    const { text } = await transcriptionProvider.transcribe({
      ...segment,
      ...(language && { language }),
      ...(previous && { prompt: previous }),
      ...(signal && { signal }),
    });
    texts.push(text.trim());
    reportProgress?.(index + 1, segments.length);
  }

  return { text: texts.filter(Boolean).join(' '), calls: segments.length };
}
