import { describe, expect, it } from 'vitest';

import { ProviderAbortedError, UpstreamError, UpstreamTimeoutError } from '../errors';
import { createFakeTranscriptionProvider } from './fake';

const input = { buffer: Buffer.from('audio'), fileName: 'talk.mp3', mimeType: 'audio/mpeg' };

describe('createFakeTranscriptionProvider', () => {
  it('describes the received file by default', async () => {
    const provider = createFakeTranscriptionProvider();

    expect(provider.model).toBe('fake');
    await expect(provider.transcribe(input)).resolves.toEqual({
      text: 'Fake transcript of "talk.mp3" (5 bytes, language: auto).',
    });
  });

  it('reports the forwarded language', async () => {
    const provider = createFakeTranscriptionProvider();

    await expect(provider.transcribe({ ...input, language: 'de' })).resolves.toEqual({
      text: 'Fake transcript of "talk.mp3" (5 bytes, language: de).',
    });
  });

  it('returns the configured text', async () => {
    const provider = createFakeTranscriptionProvider({ text: 'Hello.' });

    await expect(provider.transcribe(input)).resolves.toEqual({ text: 'Hello.' });
  });

  it('throws UpstreamError when configured to fail', async () => {
    const provider = createFakeTranscriptionProvider({ fail: 'upstream' });

    await expect(provider.transcribe(input)).rejects.toBeInstanceOf(UpstreamError);
  });

  it('throws UpstreamTimeoutError when configured to time out', async () => {
    const provider = createFakeTranscriptionProvider({ fail: 'timeout' });

    await expect(provider.transcribe(input)).rejects.toBeInstanceOf(UpstreamTimeoutError);
  });

  it('throws ProviderAbortedError when the signal fires during the delay', async () => {
    const provider = createFakeTranscriptionProvider({ delayMs: 10_000 });
    const controller = new AbortController();

    const result = provider.transcribe({ ...input, signal: controller.signal });
    controller.abort();

    await expect(result).rejects.toBeInstanceOf(ProviderAbortedError);
  });
});
