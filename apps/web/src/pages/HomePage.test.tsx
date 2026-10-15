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
  fireEvent.change(screen.getByLabelText(/audio file/i), { target: { files: [file] } });
}

const mp3 = () => new File(['fake audio'], 'talk.mp3', { type: 'audio/mpeg' });
const transcribeButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Transcribe' });

describe('HomePage', () => {
  it('rejects an unsupported file before uploading', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderHomePage();

    chooseFile(new File(['hello'], 'notes.txt', { type: 'text/plain' }));

    expect(screen.getByRole('alert').textContent).toMatch(/file type is not supported/i);
    expect(transcribeButton().disabled).toBe(true);
    fireEvent.click(transcribeButton());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads the file and shows the transcript', async () => {
    const result: TranscribeResponse = {
      mode: 'transcript',
      sourceLang: 'auto',
      transcript: 'Hello, world.',
      models: { transcription: 'gpt-4o-transcribe' },
      processingMs: 1500,
    };
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse(200, result)));
    vi.stubGlobal('fetch', fetchMock);
    renderHomePage();

    chooseFile(mp3());
    fireEvent.click(transcribeButton());

    expect(await screen.findByText('Hello, world.')).toBeDefined();
    expect(screen.getByText('gpt-4o-transcribe · 1.5 s')).toBeDefined();
    // Focus moves to the result so keyboard and screen reader users land on it.
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Transcript' }));

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/transcribe');
    expect(init.method).toBe('POST');
    expect((init.body as FormData).get('file')).toBeInstanceOf(File);
  });

  it('disables the button and shows progress while transcribing', async () => {
    // A request that never finishes keeps the mutation pending.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderHomePage();

    chooseFile(mp3());
    fireEvent.click(transcribeButton());

    expect(await screen.findByText(/transcribing… this can take up to a minute/i)).toBeDefined();
    expect(transcribeButton().disabled).toBe(true);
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
    fireEvent.click(transcribeButton());

    expect(await screen.findByText('The file is too large. The limit is 25 MB.')).toBeDefined();
  });

  it('shows a friendly message when the server is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    renderHomePage();

    chooseFile(mp3());
    fireEvent.click(transcribeButton());

    expect(await screen.findByText(/could not reach the server/i)).toBeDefined();
  });
});
