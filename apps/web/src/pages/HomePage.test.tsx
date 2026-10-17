import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ApiError, TranscribeResponse } from '@voxscribe/shared';
import { describe, expect, it, vi } from 'vitest';

import { HomePage } from './HomePage';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderHomePage() {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <HomePage />
    </QueryClientProvider>,
  );
}

/** Picks a file in the input — RTL's `fireEvent` is enough, no user-event dependency needed. */
function chooseFile(file: File) {
  fireEvent.change(screen.getByLabelText(/audio or video file/i), { target: { files: [file] } });
}

function chooseMode(name: 'Transcript' | 'Translation' | 'Summary') {
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${name}`) }));
}

function selectLanguage(label: string, code: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value: code } });
}

const mp3 = () => new File(['fake audio'], 'talk.mp3', { type: 'audio/mpeg' });
const submitButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: /^(Transcribe|Translate|Summarize)$/ });

/** RHF validates asynchronously; wait until the button reflects the chosen file. */
async function waitForSubmitEnabled() {
  await vi.waitFor(() => {
    expect(submitButton().disabled).toBe(false);
  });
}

function sentFields(fetchMock: ReturnType<typeof vi.fn>): Record<string, FormDataEntryValue> {
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  return Object.fromEntries((init.body as FormData).entries());
}

const transcriptResult: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'Hello, world.',
  models: { transcription: 'gpt-4o-transcribe' },
  processingMs: 1500,
};

describe('HomePage', () => {
  it('rejects an unsupported file before uploading', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderHomePage();

    chooseFile(new File(['hello'], 'notes.txt', { type: 'text/plain' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/file type is not supported/i);
    expect(submitButton().disabled).toBe(true);
    fireEvent.click(submitButton());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a file over the size limit before uploading', async () => {
    renderHomePage();
    const big = mp3();
    // Over the limit with or without browser extraction (jsdom has no Worker).
    Object.defineProperty(big, 'size', { value: 501 * 1024 * 1024 });

    chooseFile(big);

    expect((await screen.findByRole('alert')).textContent).toMatch(/file is too large/i);
    expect(submitButton().disabled).toBe(true);
  });

  it('keeps the button disabled until a file is chosen', () => {
    renderHomePage();

    expect(submitButton().disabled).toBe(true);
  });

  it('uploads the file and shows the transcript', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse(200, transcriptResult)));
    vi.stubGlobal('fetch', fetchMock);
    renderHomePage();

    chooseFile(mp3());
    await waitForSubmitEnabled();
    fireEvent.click(submitButton());

    expect(await screen.findByText('Hello, world.')).toBeDefined();
    expect(screen.getByText('gpt-4o-transcribe · 1.5 s')).toBeDefined();
    // Focus moves to the result so keyboard and screen reader users land on it.
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Transcript' }));

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/transcribe');
    expect(init.method).toBe('POST');
  });

  it('disables the form and shows progress while transcribing', async () => {
    // A request that never finishes keeps the mutation pending.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderHomePage();

    chooseFile(mp3());
    await waitForSubmitEnabled();
    fireEvent.click(submitButton());

    expect(await screen.findByText(/transcribing… this can take up to a minute/i)).toBeDefined();
    // Disabled through the surrounding <fieldset>: the elements' own `disabled` stays false,
    // so check the `:disabled` state the browser actually applies.
    expect(submitButton().matches(':disabled')).toBe(true);
    expect(screen.getByLabelText('Spoken language').matches(':disabled')).toBe(true);
  });

  it('shows a friendly message for an API error', async () => {
    const error: ApiError = {
      error: { code: 'FILE_TOO_LARGE', message: 'File is too large. The limit is 25 MB.' },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonResponse(413, error))),
    );
    renderHomePage();

    chooseFile(mp3());
    await waitForSubmitEnabled();
    fireEvent.click(submitButton());

    expect(await screen.findByText('The file is too large. The limit is 500 MB.')).toBeDefined();
  });

  it('shows a friendly message when the server is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    renderHomePage();

    chooseFile(mp3());
    await waitForSubmitEnabled();
    fireEvent.click(submitButton());

    expect(await screen.findByText(/could not reach the server/i)).toBeDefined();
  });

  describe('modes and languages', () => {
    it('hides the target language in transcript mode and shows it otherwise', () => {
      renderHomePage();

      expect(screen.queryByLabelText('Translate into')).toBeNull();
      chooseMode('Translation');
      expect(screen.getByLabelText('Translate into')).toBeDefined();
      chooseMode('Summary');
      expect(screen.getByLabelText('Summary language')).toBeDefined();
      chooseMode('Transcript');
      expect(screen.queryByLabelText('Summary language')).toBeNull();
    });

    it('labels the submit button by mode', () => {
      renderHomePage();

      chooseMode('Translation');
      expect(submitButton().textContent).toBe('Translate');
      chooseMode('Summary');
      expect(submitButton().textContent).toBe('Summarize');
    });

    it('blocks a translation into the source language and sends no request', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      renderHomePage();

      chooseFile(mp3());
      chooseMode('Translation');
      selectLanguage('Translate into', 'ru');
      selectLanguage('Spoken language', 'ru');

      expect((await screen.findByRole('alert')).textContent).toMatch(/nothing to translate/i);
      fireEvent.click(submitButton());
      // Give a would-be submit time to happen.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
      ['Transcript', { sourceLang: 'auto', mode: 'transcript' }],
      ['Translation', { sourceLang: 'de', mode: 'translation', targetLang: 'uk' }],
      ['Summary', { sourceLang: 'de', mode: 'summary', targetLang: 'uk' }],
    ] as const)('sends the right fields in %s mode', async (modeName, expected) => {
      const fetchMock = vi.fn(() => Promise.resolve(jsonResponse(200, transcriptResult)));
      vi.stubGlobal('fetch', fetchMock);
      renderHomePage();

      chooseFile(mp3());
      chooseMode(modeName);
      if (modeName !== 'Transcript') {
        selectLanguage('Spoken language', 'de');
        selectLanguage(modeName === 'Summary' ? 'Summary language' : 'Translate into', 'uk');
      }
      await waitForSubmitEnabled();
      fireEvent.click(submitButton());

      await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalledOnce();
      });
      const { file, ...fields } = sentFields(fetchMock);
      expect(file).toBeInstanceOf(File);
      // `toEqual` on the whole object: no `targetLang` may be sent for a transcript.
      expect(fields).toEqual(expected);
    });

    it('shows the mode-specific progress text', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => new Promise<Response>(() => undefined)),
      );
      renderHomePage();

      chooseFile(mp3());
      chooseMode('Summary');
      await waitForSubmitEnabled();
      fireEvent.click(submitButton());

      expect(await screen.findByText(/transcribing and summarizing/i)).toBeDefined();
    });

    it('shows the output and the collapsible transcript', async () => {
      const result: TranscribeResponse = {
        mode: 'translation',
        sourceLang: 'en',
        targetLang: 'ru',
        transcript: 'Hello, world.',
        output: 'Привет, мир.',
        models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
        usage: { llmInputTokens: 50, llmOutputTokens: 10 },
        processingMs: 2000,
      };
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(jsonResponse(200, result))),
      );
      renderHomePage();

      chooseFile(mp3());
      chooseMode('Translation');
      await waitForSubmitEnabled();
      fireEvent.click(submitButton());

      expect(await screen.findByText('Привет, мир.')).toBeDefined();
      expect(screen.getByText('Original transcript').closest('details')?.textContent).toContain(
        'Hello, world.',
      );
    });
  });
});
