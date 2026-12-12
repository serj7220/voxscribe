/** A transcript, a translation or a summary — line breaks kept, an empty text explained. */
export function TextBlock({ text }: { text: string }) {
  return text === '' ? (
    <p className="text-fg-subtle italic">No speech detected.</p>
  ) : (
    <p className="leading-relaxed whitespace-pre-wrap">{text}</p>
  );
}
