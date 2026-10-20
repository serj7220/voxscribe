import { describe, expect, it, vi } from 'vitest';

import {
  ProviderAbortedError,
  UpstreamError,
  UpstreamRejectedError,
  UpstreamTimeoutError,
} from '../errors';
import { createOpenAiTranscriptionProvider, type OpenAiTranscriptionOptions } from './openai';

const API_KEY = 'sk-test-secret';
const input = { buffer: Buffer.from('audio'), fileName: 'talk.mp3', mimeType: 'audio/mpeg' };

type Fetch = NonNullable<OpenAiTranscriptionOptions['fetch']>;

function urlOf(input: Parameters<Fetch>[0]): string {
  return input instanceof Request ? input.url : input.toString();
}

/**
 * `apiFetch` receives only the calls to the OpenAI API. Before the first request the SDK probes
 * the fetch implementation with a `data:` URL — that one goes to the real `fetch`, which
 * resolves it locally without network.
 */
function createProvider(apiFetch: Fetch) {
  return createOpenAiTranscriptionProvider({
    apiKey: API_KEY,
    model: 'gpt-4o-transcribe',
    timeoutMs: 50,
    fetch: (input, init) =>
      urlOf(input).startsWith('data:') ? globalThis.fetch(input, init) : apiFetch(input, init),
  });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A request that never answers but rejects like the real `fetch` once its signal is aborted. */
const hangingFetch: Fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(new DOMException('This operation was aborted', 'AbortError'));
    });
  });

describe('createOpenAiTranscriptionProvider', () => {
  it('sends the file to the transcriptions endpoint and returns the text', async () => {
    const fetch = vi
      .fn<Fetch>()
      .mockImplementation(() => Promise.resolve(jsonResponse(200, { text: 'Hello, world.' })));
    const provider = createProvider(fetch);

    await expect(provider.transcribe(input)).resolves.toEqual({ text: 'Hello, world.' });
    expect(provider.model).toBe('gpt-4o-transcribe');
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url && urlOf(url)).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(init?.method).toBe('POST');
  });

  it.each([
    ['sends the language when given', { language: 'de' }, 'de'],
    ['omits the language for auto-detection', {}, null],
  ] as const)('%s', async (_case, options, expected) => {
    const fetch = vi.fn<Fetch>().mockResolvedValue(jsonResponse(200, { text: 'ok' }));

    await createProvider(fetch).transcribe({ ...input, ...options });

    const body = fetch.mock.calls[0]?.[1]?.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('language')).toBe(expected);
  });

  it('sends the previous segment as the prompt when given', async () => {
    // A fresh Response per call: a body can be read only once.
    const fetch = vi
      .fn<Fetch>()
      .mockImplementation(() => Promise.resolve(jsonResponse(200, { text: 'ok' })));

    await createProvider(fetch).transcribe({ ...input, prompt: '…end of part one' });
    await createProvider(fetch).transcribe(input);

    const prompts = fetch.mock.calls.map(([, init]) => (init?.body as FormData).get('prompt'));
    expect(prompts).toEqual(['…end of part one', null]);
  });

  it.each([
    [400, { error: { message: 'audio duration 1548 seconds is longer than 1400 seconds' } }],
    [413, { error: { message: 'Maximum content size limit exceeded.' } }],
  ])('maps HTTP %i to UpstreamRejectedError (the audio itself)', async (status, body) => {
    const fetch = vi.fn<Fetch>().mockResolvedValue(jsonResponse(status, body));

    const error = await createProvider(fetch)
      .transcribe(input)
      .catch((error: unknown) => error);

    expect(error).toBeInstanceOf(UpstreamRejectedError);
    expect(error).toMatchObject({ message: `OpenAI request failed: status ${status}` });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([
    [401, { error: { message: 'Incorrect API key provided.' } }],
    [429, { error: { message: 'Rate limit reached.' } }],
    [500, { error: { message: 'Server error.' } }],
  ])('maps HTTP %i to UpstreamError without retrying', async (status, body) => {
    const fetch = vi.fn<Fetch>().mockResolvedValue(jsonResponse(status, body));

    const error = await createProvider(fetch)
      .transcribe(input)
      .catch((error: unknown) => error);

    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).not.toBeInstanceOf(UpstreamTimeoutError);
    expect(error).not.toBeInstanceOf(UpstreamRejectedError);
    expect(error).toMatchObject({
      provider: 'openai',
      message: `OpenAI request failed: status ${status}`,
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('maps a network failure to UpstreamError', async () => {
    const fetch = vi.fn<Fetch>().mockRejectedValue(new TypeError('fetch failed'));

    await expect(createProvider(fetch).transcribe(input)).rejects.toMatchObject({
      name: 'UpstreamError',
      message: 'OpenAI request failed: connection failed',
    });
  });

  it('maps a timeout to UpstreamTimeoutError', async () => {
    await expect(createProvider(hangingFetch).transcribe(input)).rejects.toBeInstanceOf(
      UpstreamTimeoutError,
    );
  });

  it('maps an aborted signal to ProviderAbortedError, not UpstreamError', async () => {
    const controller = new AbortController();
    const result = createProvider(hangingFetch).transcribe({ ...input, signal: controller.signal });
    controller.abort();

    const error = await result.catch((error: unknown) => error);

    expect(error).toBeInstanceOf(ProviderAbortedError);
    expect(error).not.toBeInstanceOf(UpstreamError);
  });

  it('never puts the API key into the error message', async () => {
    const fetch = vi.fn<Fetch>().mockResolvedValue(jsonResponse(401, { error: { message: 'x' } }));

    const error = await createProvider(fetch)
      .transcribe(input)
      .catch((error: unknown) => error);

    expect(String(error)).not.toContain(API_KEY);
  });
});
