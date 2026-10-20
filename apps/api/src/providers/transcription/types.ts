import type { LanguageCode } from '@voxscribe/shared';

export interface TranscriptionInput {
  buffer: Buffer;
  /** Original file name — providers may use its extension to detect the audio format. */
  fileName: string;
  mimeType: string;
  /** Spoken language when the user knows it; omitted means auto-detect. Improves accuracy. */
  language?: LanguageCode;
  /**
   * The end of the previous segment's transcript when a long recording is split: helps the model
   * continue names, terms and a word cut in half. A hint to the model, not an instruction.
   */
  prompt?: string;
  /** Aborts the provider call, e.g. when the client disconnects. */
  signal?: AbortSignal;
}

export interface TranscriptionResult {
  text: string;
}

/**
 * Port between the API and a speech-to-text vendor. Routes depend only on this interface,
 * so the vendor can be swapped and tests run against a fake without network or cost.
 *
 * Implementations throw `UpstreamError` / `UpstreamTimeoutError` when the vendor fails,
 * `UpstreamRejectedError` when it refuses the audio itself, and `ProviderAbortedError` when
 * `signal` fires.
 */
export interface TranscriptionProvider {
  /** Model name reported to the client, e.g. `gpt-4o-transcribe`. */
  readonly model: string;
  transcribe(input: TranscriptionInput): Promise<TranscriptionResult>;
}
