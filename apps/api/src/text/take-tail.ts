/**
 * The last ~`maxChars` characters of `text`, starting at a word boundary, so the result never
 * begins with half a word. Returns `''` when no whole word fits.
 */
export function takeTail(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  const tail = trimmed.slice(-maxChars);
  // If the cut landed inside a word, drop that partial word.
  const startsMidWord = !/\s/.test(trimmed.charAt(trimmed.length - maxChars - 1));
  if (!startsMidWord) {
    return tail.trimStart();
  }
  const firstSpace = tail.search(/\s/);
  return firstSpace === -1 ? '' : tail.slice(firstSpace).trimStart();
}
