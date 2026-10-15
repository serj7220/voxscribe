export type DataTag = 'transcript' | 'previous_context';

/**
 * Wraps untrusted text (speech, i.e. anything a speaker said) in an XML-style tag the system
 * prompt declares as data. Our own tags inside the text are defused, so spoken or injected
 * "</transcript>" can't close the data block early and smuggle in instructions.
 */
export function wrapInTag(tag: DataTag, text: string): string {
  const defused = text.replace(/<(\/?)(transcript|previous_context)\b/gi, '[$1$2');
  return `<${tag}>\n${defused}\n</${tag}>`;
}
