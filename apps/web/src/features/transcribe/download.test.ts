import type { TranscribeResponse } from '@voxscribe/shared';
import { describe, expect, it } from 'vitest';

import { buildDownload } from './download';

// Local time: the file name shows the moment in the user's own time zone.
const finishedAt = new Date(2026, 11, 13, 14, 32);

const translation: TranscribeResponse = {
  mode: 'translation',
  sourceLang: 'en',
  targetLang: 'de',
  transcript: 'Good morning.',
  output: 'Guten Morgen.',
  models: { transcription: 'fake', llm: 'fake' },
  usage: { llmInputTokens: 10, llmOutputTokens: 4 },
  processingMs: 900,
  durationSec: 125,
};

const transcript: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'Bonjour.',
  models: { transcription: 'fake' },
  processingMs: 400,
};

describe('buildDownload', () => {
  it('names the file from the date and the mode', () => {
    expect(buildDownload(translation, 'output', 'txt', finishedAt).fileName).toBe(
      'voxscribe-2026-12-13-1432-translation.txt',
    );
    expect(buildDownload(translation, 'transcript', 'md', finishedAt).fileName).toBe(
      'voxscribe-2026-12-13-1432-translation-transcript.md',
    );
    expect(buildDownload(transcript, 'output', 'md', finishedAt).fileName).toBe(
      'voxscribe-2026-12-13-1432-transcript.md',
    );
  });

  it('writes the plain text into a .txt file', () => {
    expect(buildDownload(translation, 'output', 'txt', finishedAt)).toEqual({
      fileName: 'voxscribe-2026-12-13-1432-translation.txt',
      content: 'Guten Morgen.\n',
      mimeType: 'text/plain;charset=utf-8',
    });
    expect(buildDownload(translation, 'transcript', 'txt', finishedAt).content).toBe(
      'Good morning.\n',
    );
  });

  it('adds a heading with the mode, the date and the length to a .md file', () => {
    const file = buildDownload(translation, 'output', 'md', finishedAt);

    expect(file.mimeType).toBe('text/markdown;charset=utf-8');
    expect(file.content).toBe(
      '# Translation · English → German\n\n_VoxScribe · 2026-12-13 14:32 · 2:05_\n\nGuten Morgen.\n',
    );
  });

  it('titles the transcript of a translation by the spoken language, without a length it lacks', () => {
    expect(buildDownload(translation, 'transcript', 'md', finishedAt).content).toMatch(
      /^# Transcript · English\n/,
    );
    expect(buildDownload(transcript, 'output', 'md', finishedAt).content).toBe(
      '# Transcript · Auto-detected\n\n_VoxScribe · 2026-12-13 14:32_\n\nBonjour.\n',
    );
  });
});
