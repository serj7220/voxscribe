import { describe, expect, it, vi } from 'vitest';

import { ProviderAbortedError, UpstreamError, UpstreamTimeoutError } from '../errors';
import { type AnthropicLlmOptions, createAnthropicLlmProvider } from './anthropic';

const API_KEY = 'sk-ant-test-secret';
const input = {
  system: 'You translate.',
  prompt: '<transcript>Hello.</transcript>',
  maxTokens: 100,
};

type Fetch = NonNullable<AnthropicLlmOptions['fetch']>;

function urlOf(input: Parameters<Fetch>[0]): string {
  return input instanceof Request ? input.url : input.toString();
}

/**
 * `apiFetch` receives only the calls to the Anthropic API. Like the OpenAI SDK, the client may
 * probe the fetch implementation with a `data:` URL — that one goes to the real `fetch`.
 */
function createProvider(apiFetch: Fetch) {
  return createAnthropicLlmProvider({
    apiKey: API_KEY,
    model: 'claude-sonnet-5',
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

function messageResponse(overrides: Record<string, unknown> = {}): Response {
  return jsonResponse(200, {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5',
    content: [
      { type: 'text', text: 'Привет, ' },
      { type: 'text', text: 'мир.' },
    ],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 42, output_tokens: 7 },
    ...overrides,
  });
}

/** A request that never answers but rejects like the real `fetch` once its signal is aborted. */
const hangingFetch: Fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(new DOMException('This operation was aborted', 'AbortError'));
    });
  });

describe('createAnthropicLlmProvider', () => {
  it('calls the Messages API and maps text and usage', async () => {
    const fetch = vi.fn<Fetch>().mockResolvedValue(messageResponse());
    const provider = createProvider(fetch);

    await expect(provider.complete(input)).resolves.toEqual({
      text: 'Привет, мир.',
      usage: { inputTokens: 42, outputTokens: 7 },
      stopReason: 'end_turn',
    });
    expect(provider.model).toBe('claude-sonnet-5');
    expect(fetch).toHaveBeenCalledOnce();

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url && urlOf(url)).toBe('https://api.anthropic.com/v1/messages');
    // The SDK sends JSON bodies as strings.
    expect(JSON.parse(init?.body as string)).toMatchObject({
      model: 'claude-sonnet-5',
      max_tokens: 100,
      system: 'You translate.',
      messages: [{ role: 'user', content: '<transcript>Hello.</transcript>' }],
      thinking: { type: 'disabled' },
    });
  });

  it.each([
    ['max_tokens', 'LLM output truncated'],
    ['refusal', 'LLM refused the request'],
  ])('treats stop reason %s as UpstreamError', async (stopReason, message) => {
    const fetch = vi.fn<Fetch>().mockResolvedValue(messageResponse({ stop_reason: stopReason }));

    await expect(createProvider(fetch).complete(input)).rejects.toMatchObject({
      name: 'UpstreamError',
      provider: 'anthropic',
      message,
    });
  });

  it.each([
    [400, 'invalid_request_error'],
    [401, 'authentication_error'],
    [529, 'overloaded_error'],
  ])('maps HTTP %i to UpstreamError without retrying', async (status, type) => {
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValue(jsonResponse(status, { type: 'error', error: { type, message: 'x' } }));

    const error = await createProvider(fetch)
      .complete(input)
      .catch((error: unknown) => error);

    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).not.toBeInstanceOf(UpstreamTimeoutError);
    expect(error).toMatchObject({ message: `Anthropic request failed: status ${status}` });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('maps a network failure to UpstreamError', async () => {
    const fetch = vi.fn<Fetch>().mockRejectedValue(new TypeError('fetch failed'));

    await expect(createProvider(fetch).complete(input)).rejects.toMatchObject({
      name: 'UpstreamError',
      message: 'Anthropic request failed: connection failed',
    });
  });

  it('maps a timeout to UpstreamTimeoutError', async () => {
    await expect(createProvider(hangingFetch).complete(input)).rejects.toBeInstanceOf(
      UpstreamTimeoutError,
    );
  });

  it('maps an aborted signal to ProviderAbortedError, not UpstreamError', async () => {
    const controller = new AbortController();
    const result = createProvider(hangingFetch).complete({ ...input, signal: controller.signal });
    controller.abort();

    const error = await result.catch((error: unknown) => error);

    expect(error).toBeInstanceOf(ProviderAbortedError);
    expect(error).not.toBeInstanceOf(UpstreamError);
  });

  it('never puts the API key into the error message', async () => {
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValue(jsonResponse(401, { type: 'error', error: { type: 'x', message: 'x' } }));

    const error = await createProvider(fetch)
      .complete(input)
      .catch((error: unknown) => error);

    expect(String(error)).not.toContain(API_KEY);
  });
});
