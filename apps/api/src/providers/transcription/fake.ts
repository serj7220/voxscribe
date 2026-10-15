import { setTimeout as delay } from 'node:timers/promises';

import { ProviderAbortedError, UpstreamError, UpstreamTimeoutError } from '../errors';
import type { TranscriptionProvider } from './types';

const PROVIDER = 'fake';

export interface FakeTranscriptionOptions {
  /** Fixed transcript. By default the text describes the received file and language. */
  text?: string;
  /** Simulated processing time; aborting the signal during the delay cancels the call. */
  delayMs?: number;
  /** Simulate a vendor failure instead of returning text. */
  fail?: 'upstream' | 'timeout';
}

/**
 * Deterministic provider for tests, CI and running the app without an API key.
 * It never touches the network.
 */
export function createFakeTranscriptionProvider({
  text,
  delayMs = 0,
  fail,
}: FakeTranscriptionOptions = {}): TranscriptionProvider {
  return {
    model: 'fake',
    async transcribe({ buffer, fileName, language, signal }) {
      try {
        await delay(delayMs, undefined, { signal });
      } catch (error) {
        throw new ProviderAbortedError('Transcription aborted by the client', { cause: error });
      }

      if (fail === 'upstream') {
        throw new UpstreamError(PROVIDER, 'Simulated upstream failure');
      }
      if (fail === 'timeout') {
        throw new UpstreamTimeoutError(PROVIDER, 'Simulated upstream timeout');
      }
      // The language is part of the text, so tests and a fake-mode run in the browser show
      // whether it was forwarded.
      return {
        text:
          text ??
          `Fake transcript of "${fileName}" (${buffer.byteLength} bytes, language: ${language ?? 'auto'}).`,
      };
    },
  };
}
