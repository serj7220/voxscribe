import { fireEvent, render, screen } from '@testing-library/react';
import type { TranscribeResponse } from '@voxscribe/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TranscriptResult } from './TranscriptResult';

const result: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'Hello, world.',
  models: { transcription: 'fake' },
  processingMs: 20,
};

/** jsdom has no Clipboard API, so the test installs one. */
function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

describe('TranscriptResult', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('copies the transcript to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    mockClipboard(writeText);
    render(<TranscriptResult result={result} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeDefined();
    expect(writeText).toHaveBeenCalledWith('Hello, world.');
  });

  it('reports a failed copy instead of failing silently', async () => {
    mockClipboard(() => Promise.reject(new Error('Permission denied')));
    render(<TranscriptResult result={result} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeDefined();
  });

  it('says so when the audio contains no speech', () => {
    render(<TranscriptResult result={{ ...result, transcript: '' }} />);

    expect(screen.getByText('No speech detected.')).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true);
  });
});
