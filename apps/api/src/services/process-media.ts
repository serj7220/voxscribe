import type {
  JobProgress,
  RunningJobStage,
  TranscribeOptions,
  TranscribeResponse,
} from '@voxscribe/shared';

import type { LlmProvider } from '../providers/llm';
import type { TranscriptionProvider } from '../providers/transcription';
import { summarizeText } from './summarize';
import { type AudioSegment, transcribeSegments } from './transcribe';
import { translateText } from './translate';
import type { LlmStepResult } from './types';

export interface ProcessMediaInput {
  /** One file, or the segments of a long recording in order (see `prepareAudio`). */
  audio: AudioSegment[];
  options: TranscribeOptions;
  /** Cancels the transcription and every in-flight LLM call. */
  signal?: AbortSignal;
  /** Called when a stage starts: `transcribing`, then `translating` or `summarizing`. */
  onStage?: (stage: RunningJobStage) => void;
  /**
   * Steps inside the current stage — transcribed segments (see `transcribeSegments`) and
   * translated chunks (see `translateText`).
   */
  onProgress?: (progress: JobProgress) => void;
}

export interface ProcessMediaDeps {
  transcriptionProvider: TranscriptionProvider;
  llmProvider: LlmProvider;
  llm: { maxOutputTokens: number; chunkChars: number; concurrency: number };
}

export interface ProcessMediaResult {
  response: TranscribeResponse;
  /** Log-only details that are not part of the API response. */
  stats: { promptVersion?: string; transcriptionCalls: number; llmCalls: number };
}

/**
 * The whole pipeline for one upload: transcribe → translate | summarize | nothing.
 * Transcript mode never calls the LLM. Providers throw the shared provider errors; mapping them
 * to HTTP is the route's job.
 */
export async function processMedia(
  { audio, options, signal, onStage, onProgress }: ProcessMediaInput,
  { transcriptionProvider, llmProvider, llm }: ProcessMediaDeps,
): Promise<ProcessMediaResult> {
  const startedAt = performance.now();
  const elapsedMs = () => Math.round(performance.now() - startedAt);
  const { sourceLang } = options;
  const reportProgress =
    onProgress &&
    ((done: number, total: number) => {
      onProgress({ done, total });
    });

  onStage?.('transcribing');
  const { text: transcript, calls: transcriptionCalls } = await transcribeSegments(
    {
      segments: audio,
      // `auto` means "let the model detect it" — the provider gets no language at all.
      ...(sourceLang !== 'auto' && { language: sourceLang }),
      ...(signal && { signal }),
      ...(reportProgress && { onProgress: reportProgress }),
    },
    { transcriptionProvider },
  );

  if (options.mode === 'transcript') {
    return {
      response: {
        mode: 'transcript',
        sourceLang,
        transcript,
        models: { transcription: transcriptionProvider.model },
        processingMs: elapsedMs(),
      },
      stats: { transcriptionCalls, llmCalls: 0 },
    };
  }

  const { mode, targetLang } = options;
  // TranscribeOptionsSchema guarantees it for translation and summary.
  if (targetLang === undefined) {
    throw new Error(`targetLang is required for mode "${mode}"`);
  }

  onStage?.(mode === 'translation' ? 'translating' : 'summarizing');
  const step: LlmStepResult =
    mode === 'translation'
      ? await translateText(
          {
            text: transcript,
            sourceLang,
            targetLang,
            ...(signal && { signal }),
            ...(reportProgress && { onProgress: reportProgress }),
          },
          { llmProvider, ...llm },
        )
      : await summarizeText(
          { text: transcript, targetLang, ...(signal && { signal }) },
          { llmProvider, maxOutputTokens: llm.maxOutputTokens },
        );

  return {
    response: {
      mode,
      sourceLang,
      targetLang,
      transcript,
      output: step.text,
      models: { transcription: transcriptionProvider.model, llm: llmProvider.model },
      usage: { llmInputTokens: step.usage.inputTokens, llmOutputTokens: step.usage.outputTokens },
      processingMs: elapsedMs(),
    },
    stats: { promptVersion: step.promptVersion, transcriptionCalls, llmCalls: step.llmCalls },
  };
}
