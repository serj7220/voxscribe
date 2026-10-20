import OpenAI, {
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  type ClientOptions,
  toFile,
} from 'openai';

import {
  ProviderAbortedError,
  UpstreamError,
  UpstreamRejectedError,
  UpstreamTimeoutError,
} from '../errors';
import type { TranscriptionProvider } from './types';

const PROVIDER = 'openai';

/**
 * Statuses that mean "this audio can't be processed" (too long, unreadable, too large) rather
 * than a problem on our side (401/403 — the key) or a temporary one (429, 5xx).
 */
const REJECTED_INPUT_STATUSES = new Set([400, 413, 415, 422]);

export interface OpenAiTranscriptionOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** Replaces the HTTP client — tests pass a fake to exercise the SDK without network. */
  fetch?: ClientOptions['fetch'];
}

export function createOpenAiTranscriptionProvider({
  apiKey,
  model,
  timeoutMs,
  fetch,
}: OpenAiTranscriptionOptions): TranscriptionProvider {
  const client = new OpenAI({
    apiKey,
    fetch,
    timeout: timeoutMs,
    // The SDK retries twice by default, re-uploading the whole file each time and multiplying
    // the worst-case latency. Retries are a deliberate decision for later, not a default.
    maxRetries: 0,
  });

  return {
    model,
    async transcribe({ buffer, fileName, mimeType, language, prompt, signal }) {
      try {
        const file = await toFile(buffer, fileName, { type: mimeType });
        const transcription = await client.audio.transcriptions.create(
          {
            file,
            model,
            response_format: 'json',
            // ISO 639-1, same codes as `LanguageCode`. Omitted → the model detects the language.
            ...(language && { language }),
            ...(prompt && { prompt }),
          },
          { signal },
        );
        return { text: transcription.text };
      } catch (error) {
        throw toProviderError(error);
      }
    },
  };
}

/** Maps SDK errors to the provider-neutral errors the routes understand. */
function toProviderError(error: unknown): unknown {
  // Order matters: both classes below extend APIError.
  if (error instanceof APIUserAbortError) {
    return new ProviderAbortedError('Transcription aborted by the client', { cause: error });
  }
  if (error instanceof APIConnectionTimeoutError) {
    return new UpstreamTimeoutError(PROVIDER, 'OpenAI request timed out', { cause: error });
  }
  if (error instanceof APIError) {
    // `instanceof APIError` loses the status type (the generic defaults to `any`).
    const { status } = error as { status: number | undefined };
    if (status !== undefined && REJECTED_INPUT_STATUSES.has(status)) {
      return new UpstreamRejectedError(PROVIDER, `OpenAI request failed: status ${status}`, {
        cause: error,
      });
    }
    const reason = status === undefined ? 'connection failed' : `status ${status}`;
    return new UpstreamError(PROVIDER, `OpenAI request failed: ${reason}`, { cause: error });
  }
  // Anything else is a bug on our side — let it surface as a 500.
  return error;
}
