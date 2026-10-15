import OpenAI, {
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  type ClientOptions,
  toFile,
} from 'openai';

import { ProviderAbortedError, UpstreamError, UpstreamTimeoutError } from '../errors';
import type { TranscriptionProvider } from './types';

const PROVIDER = 'openai';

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
    async transcribe({ buffer, fileName, mimeType, language, signal }) {
      try {
        const file = await toFile(buffer, fileName, { type: mimeType });
        const transcription = await client.audio.transcriptions.create(
          // ISO 639-1, same codes as `LanguageCode`. Omitted → the model detects the language.
          { file, model, response_format: 'json', ...(language && { language }) },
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
    const reason = error.status === undefined ? 'connection failed' : `status ${error.status}`;
    return new UpstreamError(PROVIDER, `OpenAI request failed: ${reason}`, { cause: error });
  }
  // Anything else is a bug on our side — let it surface as a 500.
  return error;
}
