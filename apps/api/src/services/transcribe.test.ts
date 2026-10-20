import { describe, expect, it, vi } from 'vitest';

import { ProviderAbortedError, UpstreamRejectedError } from '../providers/errors';
import type { TranscriptionProvider } from '../providers/transcription';
import { type AudioSegment, transcribeSegments } from './transcribe';

const segment = (name: string): AudioSegment => ({
  buffer: Buffer.from(name),
  fileName: name,
  mimeType: 'audio/mpeg',
});

/** Answers with a fixed text per file name. */
function setup(texts: Record<string, string>) {
  const transcribe = vi.fn<TranscriptionProvider['transcribe']>(({ fileName }) =>
    Promise.resolve({ text: texts[fileName] ?? '' }),
  );
  return { transcribe, transcriptionProvider: { model: 'fake-stt', transcribe } };
}

describe('transcribeSegments', () => {
  it('transcribes the segments in order and joins the texts', async () => {
    const { transcribe, transcriptionProvider } = setup({
      a: ' First part. ',
      b: 'Second part.',
      c: 'Third part.',
    });

    const result = await transcribeSegments(
      { segments: [segment('a'), segment('b'), segment('c')], language: 'en' },
      { transcriptionProvider },
    );

    expect(result).toEqual({ text: 'First part. Second part. Third part.', calls: 3 });
    expect(transcribe.mock.calls.map(([call]) => [call.fileName, call.language])).toEqual([
      ['a', 'en'],
      ['b', 'en'],
      ['c', 'en'],
    ]);
  });

  it('gives each request the end of the previous transcript as the prompt', async () => {
    const long = `${'word '.repeat(200)}Kubernetes ingress`;
    const { transcribe, transcriptionProvider } = setup({ a: long, b: 'Short.' });

    await transcribeSegments({ segments: [segment('a'), segment('b')] }, { transcriptionProvider });

    const [first, second] = transcribe.mock.calls.map(([call]) => call);
    expect(first).not.toHaveProperty('prompt');
    expect(second?.prompt).toMatch(/Kubernetes ingress$/);
    expect(second?.prompt?.length).toBeLessThanOrEqual(500);
    expect(second?.prompt).toMatch(/^word/);
  });

  it('skips a silent segment: no empty text joined, the last speech stays the prompt', async () => {
    const { transcribe, transcriptionProvider } = setup({ a: 'Hello.', b: '  ', c: 'Bye.' });

    const result = await transcribeSegments(
      { segments: [segment('a'), segment('b'), segment('c')] },
      { transcriptionProvider },
    );

    expect(result.text).toBe('Hello. Bye.');
    expect(transcribe.mock.calls[2]?.[0].prompt).toBe('Hello.');
  });

  it('reports progress for several segments and nothing for one file', async () => {
    const { transcriptionProvider } = setup({});
    const several = vi.fn();
    const single = vi.fn();

    await transcribeSegments(
      { segments: [segment('a'), segment('b')], onProgress: several },
      { transcriptionProvider },
    );
    await transcribeSegments(
      { segments: [segment('a')], onProgress: single },
      { transcriptionProvider },
    );

    expect(several.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
    expect(single).not.toHaveBeenCalled();
  });

  it('stops at the first failure without sending the remaining segments', async () => {
    const { transcribe, transcriptionProvider } = setup({});
    transcribe.mockRejectedValueOnce(new UpstreamRejectedError('openai', 'status 400'));

    await expect(
      transcribeSegments({ segments: [segment('a'), segment('b')] }, { transcriptionProvider }),
    ).rejects.toBeInstanceOf(UpstreamRejectedError);
    expect(transcribe).toHaveBeenCalledOnce();
  });

  it('passes the signal and stops after an abort', async () => {
    const { transcribe, transcriptionProvider } = setup({});
    const controller = new AbortController();
    transcribe.mockImplementationOnce(({ signal }) => {
      controller.abort();
      expect(signal).toBe(controller.signal);
      return Promise.reject(new ProviderAbortedError('aborted'));
    });

    await expect(
      transcribeSegments(
        { segments: [segment('a'), segment('b')], signal: controller.signal },
        { transcriptionProvider },
      ),
    ).rejects.toBeInstanceOf(ProviderAbortedError);
    expect(transcribe).toHaveBeenCalledOnce();
  });
});
