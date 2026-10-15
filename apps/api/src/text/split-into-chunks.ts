// Sentence rules from Unicode (UAX #29) work for every supported language, so no locale is needed.
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' });

/**
 * Splits text into chunks of at most `maxChars` characters for separate LLM calls.
 *
 * Packs whole sentences; a sentence longer than `maxChars` is split between words. Never cuts
 * inside a word — a single word longer than `maxChars` becomes its own (oversized) chunk.
 * No text is lost: joining the chunks with spaces gives the input up to whitespace.
 */
export function splitIntoChunks(text: string, maxChars: number): string[] {
  if (!Number.isInteger(maxChars) || maxChars < 1) {
    throw new RangeError(`maxChars must be a positive integer, got ${maxChars}`);
  }

  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    const chunk = current.trim();
    if (chunk !== '') {
      chunks.push(chunk);
    }
    current = '';
  };

  // Pieces keep their trailing whitespace, so concatenating them restores the original spacing.
  const append = (piece: string) => {
    if (current.trim() !== '' && (current + piece).trim().length > maxChars) {
      flush();
    }
    current += piece;
  };

  for (const { segment } of sentences.segment(text)) {
    if (segment.trim().length <= maxChars) {
      append(segment);
    } else {
      // Split after each whitespace character: "a  b" → ["a ", " ", "b"].
      for (const word of segment.split(/(?<=\s)/)) {
        append(word);
      }
    }
  }
  flush();

  return chunks;
}
