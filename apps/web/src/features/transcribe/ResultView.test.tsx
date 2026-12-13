import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { SummaryResponse, TranscribeResponse } from '@voxscribe/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ResultView, type ResultViewProps } from './ResultView';

const JOB_ID = '11111111-1111-4111-8111-111111111111';

const transcriptResult: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'Hello, world.',
  models: { transcription: 'fake' },
  processingMs: 20,
};

const translationResult: TranscribeResponse = {
  mode: 'translation',
  sourceLang: 'en',
  targetLang: 'de',
  transcript: 'Hello, world.',
  output: 'Hallo, Welt.',
  models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
  usage: { llmInputTokens: 100, llmOutputTokens: 20 },
  processingMs: 2100,
};

const summaryResult: TranscribeResponse = {
  mode: 'summary',
  sourceLang: 'en',
  targetLang: 'de',
  transcript: 'Hello, world.',
  output: 'Viele Grüße an die Welt.',
  models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
  usage: { llmInputTokens: 120, llmOutputTokens: 30 },
  processingMs: 3200,
};

const summaryResponse: SummaryResponse = {
  lang: 'auto',
  summary: 'A greeting.',
  model: 'claude-sonnet-5',
  usage: { llmInputTokens: 50, llmOutputTokens: 5 },
  processingMs: 900,
};

function renderResult(result: TranscribeResponse, props: Partial<ResultViewProps> = {}) {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <ResultView jobId={JOB_ID} result={result} {...props} />
    </QueryClientProvider>,
  );
}

/** jsdom has no Clipboard API, so the test installs one. */
function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

function mockFetch(...responses: (() => Promise<Response>)[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const response of responses) {
    fetchMock.mockImplementationOnce(response);
  }
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const answer =
  (body: unknown, status = 200) =>
  () =>
    Promise.resolve(Response.json(body, { status }));

describe('ResultView', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  describe('transcript mode', () => {
    it('shows the transcript with the meta line and no collapsible section', () => {
      renderResult(transcriptResult);

      expect(screen.getByRole('heading', { name: 'Transcript' })).toBeDefined();
      expect(screen.getByText('Hello, world.')).toBeDefined();
      expect(screen.getByText('fake · 0.0 s')).toBeDefined();
      expect(screen.queryByText('Original transcript')).toBeNull();
    });

    it('copies the transcript to the clipboard', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      mockClipboard(writeText);
      renderResult(transcriptResult);

      fireEvent.click(screen.getByRole('button', { name: 'Copy transcript' }));

      expect(await screen.findByRole('button', { name: 'Copied transcript' })).toBeDefined();
      expect(writeText).toHaveBeenCalledWith('Hello, world.');
    });

    it('reports a failed copy instead of failing silently', async () => {
      mockClipboard(() => Promise.reject(new Error('Permission denied')));
      renderResult(transcriptResult);

      fireEvent.click(screen.getByRole('button', { name: 'Copy transcript' }));

      expect(await screen.findByRole('button', { name: 'Copy failed transcript' })).toBeDefined();
    });

    it('says so when the audio contains no speech, and offers no summary', () => {
      renderResult({ ...transcriptResult, transcript: '' });

      expect(screen.getByText('No speech detected.')).toBeDefined();
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: 'Copy transcript' }).disabled,
      ).toBe(true);
      expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
    });
  });

  describe('summary mode', () => {
    it('shows the output first and the transcript in a collapsible section', () => {
      renderResult(summaryResult);

      const heading = screen.getByRole('heading', { name: 'Summary · German' });
      const output = screen.getByText('Viele Grüße an die Welt.');
      const details = screen.getByText('Original transcript').closest('details');

      // The output comes before the transcript in the document.
      expect(
        heading.compareDocumentPosition(output) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(details).not.toBeNull();
      expect(details?.open).toBe(false);
      expect(details?.textContent).toContain('Hello, world.');
    });

    it('shows both models, the time and the token usage', () => {
      renderResult(summaryResult);

      expect(
        screen.getByText('gpt-4o-transcribe · claude-sonnet-5 · 3.2 s · 120 → 30 tokens'),
      ).toBeDefined();
    });

    it('has separate copy buttons for the output and the transcript', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      mockClipboard(writeText);
      renderResult(summaryResult);

      fireEvent.click(screen.getByRole('button', { name: 'Copy summary' }));
      fireEvent.click(screen.getByRole('button', { name: 'Copy transcript' }));

      await vi.waitFor(() => {
        expect(writeText.mock.calls).toEqual([['Viele Grüße an die Welt.'], ['Hello, world.']]);
      });
    });

    it('moves focus to the heading', () => {
      renderResult(summaryResult);

      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: 'Summary · German' }),
      );
    });

    it('offers no summary of a summary', () => {
      renderResult(summaryResult);

      expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
    });
  });

  describe('Summarize', () => {
    it('asks the server for a summary of this job and shows it below the result', async () => {
      const fetchMock = mockFetch(answer(summaryResponse));
      renderResult(transcriptResult);

      fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));

      const heading = await screen.findByRole('heading', { name: 'Summary' });
      expect(screen.getByText('A greeting.')).toBeDefined();
      expect(screen.getByRole('button', { name: 'Copy summary' })).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
      expect(document.activeElement).toBe(heading);
      // No body: the server summarizes the transcript it keeps, never text from the client.
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe(`/api/jobs/${JOB_ID}/summary`);
      expect(init?.method).toBe('POST');
      expect(init?.body).toBeUndefined();
    });

    it('names the language of a translation summary', async () => {
      mockFetch(answer({ ...summaryResponse, lang: 'de', summary: 'Ein Gruß.' }));
      renderResult(translationResult);

      fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));

      expect(await screen.findByRole('heading', { name: 'Summary · German' })).toBeDefined();
      // The translation's own heading is still there, above it.
      expect(screen.getByRole('heading', { name: 'Translation · German' })).toBeDefined();
    });

    it('shows that it is working and cannot be clicked twice', async () => {
      mockFetch(() => new Promise<Response>(() => undefined));
      renderResult(transcriptResult);

      fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));

      const button = await screen.findByRole<HTMLButtonElement>('button', {
        name: 'Summarizing…',
      });
      expect(button.disabled).toBe(true);
    });

    it('explains an expired result', async () => {
      mockFetch(
        answer(
          { error: { code: 'JOB_NOT_FOUND', message: 'This job does not exist or has expired.' } },
          404,
        ),
      );
      renderResult(transcriptResult);

      fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));

      expect((await screen.findByRole('alert')).textContent).toMatch(
        /no longer on the server.*Upload the file again/,
      );
    });

    it('shows a failure and lets the user try again', async () => {
      const fetchMock = mockFetch(
        answer({ error: { code: 'UPSTREAM_ERROR', message: 'Failed.' } }, 502),
        answer(summaryResponse),
      );
      renderResult(transcriptResult);

      fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
      expect((await screen.findByRole('alert')).textContent).toMatch(/summary service/);

      fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));

      expect(await screen.findByText('A greeting.')).toBeDefined();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('hands the new summary on, e.g. to the history', async () => {
      mockFetch(answer(summaryResponse));
      const onSummary = vi.fn();
      renderResult(transcriptResult, { onSummary });

      fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));

      await vi.waitFor(() => {
        expect(onSummary).toHaveBeenCalledWith(summaryResponse);
      });
    });

    it('shows a summary made earlier instead of the button', () => {
      renderResult(transcriptResult, { summary: summaryResponse });

      expect(screen.getByText('A greeting.')).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
    });

    it('aborts the request when the result goes away', async () => {
      const fetchMock = mockFetch(() => new Promise<Response>(() => undefined));
      const { unmount } = renderResult(transcriptResult);
      fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
      await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalledOnce();
      });

      unmount();

      expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    });
  });

  describe('downloads', () => {
    /** The file the page handed to the browser: name and text. */
    function captureDownload() {
      const blobs: Blob[] = [];
      vi.stubGlobal('URL', {
        ...URL,
        createObjectURL: vi.fn((blob: Blob) => {
          blobs.push(blob);
          return 'blob:result';
        }),
        revokeObjectURL: vi.fn(),
      });
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
      return {
        fileName: () => (click.mock.contexts[0] as HTMLAnchorElement | undefined)?.download,
        text: () => blobs[0]?.text(),
      };
    }

    it('downloads the output as plain text, named after the date and the mode', async () => {
      const download = captureDownload();
      renderResult(translationResult, { finishedAt: '2026-12-13T14:32:00' });

      fireEvent.click(
        screen.getByRole('button', { name: 'Download the translation as plain text' }),
      );

      expect(download.fileName()).toBe('voxscribe-2026-12-13-1432-translation.txt');
      expect(await download.text()).toBe('Hallo, Welt.\n');
    });

    it('downloads the transcript under a translation as Markdown', async () => {
      const download = captureDownload();
      renderResult(translationResult, { finishedAt: '2026-12-13T14:32:00' });

      fireEvent.click(screen.getByRole('button', { name: 'Download the transcript as Markdown' }));

      expect(download.fileName()).toBe('voxscribe-2026-12-13-1432-translation-transcript.md');
      expect(await download.text()).toMatch(/^# Transcript · English\n[\s\S]*Hello, world\.\n$/);
    });
  });

  it('shows the recording length the server measured in the meta line', () => {
    renderResult({ ...transcriptResult, durationSec: 125 });

    expect(screen.getByText('2:05 · fake · 0.0 s')).toBeDefined();
  });
});
