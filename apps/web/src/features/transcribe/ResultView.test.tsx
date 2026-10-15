import { fireEvent, render, screen } from '@testing-library/react';
import type { TranscribeResponse } from '@voxscribe/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ResultView } from './ResultView';

const transcriptResult: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'Hello, world.',
  models: { transcription: 'fake' },
  processingMs: 20,
};

const summaryResult: TranscribeResponse = {
  mode: 'summary',
  sourceLang: 'en',
  targetLang: 'ru',
  transcript: 'Hello, world.',
  output: 'Приветствие миру.',
  models: { transcription: 'gpt-4o-transcribe', llm: 'claude-sonnet-5' },
  usage: { llmInputTokens: 120, llmOutputTokens: 30 },
  processingMs: 3200,
};

/** jsdom has no Clipboard API, so the test installs one. */
function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

describe('ResultView', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  describe('transcript mode', () => {
    it('shows the transcript with the meta line and no collapsible section', () => {
      render(<ResultView result={transcriptResult} />);

      expect(screen.getByRole('heading', { name: 'Transcript' })).toBeDefined();
      expect(screen.getByText('Hello, world.')).toBeDefined();
      expect(screen.getByText('fake · 0.0 s')).toBeDefined();
      expect(screen.queryByText('Original transcript')).toBeNull();
    });

    it('copies the transcript to the clipboard', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      mockClipboard(writeText);
      render(<ResultView result={transcriptResult} />);

      fireEvent.click(screen.getByRole('button', { name: 'Copy transcript' }));

      expect(await screen.findByRole('button', { name: 'Copied transcript' })).toBeDefined();
      expect(writeText).toHaveBeenCalledWith('Hello, world.');
    });

    it('reports a failed copy instead of failing silently', async () => {
      mockClipboard(() => Promise.reject(new Error('Permission denied')));
      render(<ResultView result={transcriptResult} />);

      fireEvent.click(screen.getByRole('button', { name: 'Copy transcript' }));

      expect(await screen.findByRole('button', { name: 'Copy failed transcript' })).toBeDefined();
    });

    it('says so when the audio contains no speech', () => {
      render(<ResultView result={{ ...transcriptResult, transcript: '' }} />);

      expect(screen.getByText('No speech detected.')).toBeDefined();
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: 'Copy transcript' }).disabled,
      ).toBe(true);
    });
  });

  describe('summary mode', () => {
    it('shows the output first and the transcript in a collapsible section', () => {
      render(<ResultView result={summaryResult} />);

      const heading = screen.getByRole('heading', { name: 'Summary · Russian' });
      const output = screen.getByText('Приветствие миру.');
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
      render(<ResultView result={summaryResult} />);

      expect(
        screen.getByText('gpt-4o-transcribe · claude-sonnet-5 · 3.2 s · 120 → 30 tokens'),
      ).toBeDefined();
    });

    it('has separate copy buttons for the output and the transcript', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      mockClipboard(writeText);
      render(<ResultView result={summaryResult} />);

      fireEvent.click(screen.getByRole('button', { name: 'Copy summary' }));
      fireEvent.click(screen.getByRole('button', { name: 'Copy transcript' }));

      await vi.waitFor(() => {
        expect(writeText.mock.calls).toEqual([['Приветствие миру.'], ['Hello, world.']]);
      });
    });

    it('moves focus to the heading', () => {
      render(<ResultView result={summaryResult} />);

      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: 'Summary · Russian' }),
      );
    });
  });
});
