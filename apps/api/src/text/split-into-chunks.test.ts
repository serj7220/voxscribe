import { describe, expect, it } from 'vitest';

import { splitIntoChunks } from './split-into-chunks';

/** "No text lost": the chunks, joined, are the input up to whitespace. */
function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const ENGLISH =
  'The meeting started at nine. We discussed the budget for next year. ' +
  'Anna presented three options! Which one is cheaper? The second one, by about 20%. ' +
  'We agreed to decide on Friday.';

const GERMAN =
  'Das Treffen begann um neun. Wir haben das Budget für das nächste Jahr besprochen. ' +
  'Anna stellte drei Varianten vor! Welche ist günstiger? Die zweite, um etwa 20%. ' +
  'Wir entscheiden am Freitag.';

describe('splitIntoChunks', () => {
  it('returns no chunks for empty or blank input', () => {
    expect(splitIntoChunks('', 100)).toEqual([]);
    expect(splitIntoChunks('  \n ', 100)).toEqual([]);
  });

  it('keeps a short text in one chunk', () => {
    expect(splitIntoChunks(ENGLISH, 1000)).toEqual([ENGLISH]);
  });

  it.each([
    ['English', ENGLISH],
    ['German', GERMAN],
  ])('splits %s on sentence boundaries within the limit', (_language, text) => {
    const chunks = splitIntoChunks(text, 70);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(70);
      // Every chunk ends a sentence.
      expect(chunk).toMatch(/[.!?]$/);
    }
    expect(normalize(chunks.join(' '))).toBe(normalize(text));
  });

  it('packs several sentences into one chunk when they fit', () => {
    expect(splitIntoChunks('One. Two. Three. Four.', 10)).toEqual(['One. Two.', 'Three.', 'Four.']);
  });

  it('splits a long sentence without punctuation between words', () => {
    const words = Array.from({ length: 200 }, (_, i) => `word${i}`);
    const text = words.join(' ');

    const chunks = splitIntoChunks(text, 50);

    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(50);
    }
    // No word was cut: every chunk consists of whole words from the input.
    expect(chunks.flatMap((chunk) => chunk.split(' '))).toEqual(words);
  });

  it('keeps a word longer than the limit whole in its own chunk', () => {
    const long = 'x'.repeat(30);

    expect(splitIntoChunks(`Short words ${long} after.`, 10)).toEqual([
      'Short',
      'words',
      long,
      'after.',
    ]);
  });

  it('preserves line breaks inside a chunk', () => {
    expect(splitIntoChunks('First line.\nSecond line.', 100)).toEqual([
      'First line.\nSecond line.',
    ]);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects maxChars = %d', (maxChars) => {
    expect(() => splitIntoChunks('Text.', maxChars)).toThrow(RangeError);
  });
});
