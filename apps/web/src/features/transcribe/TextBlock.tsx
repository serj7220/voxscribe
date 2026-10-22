/** A transcript, a translation or a summary — line breaks kept, an empty text explained. */
export function TextBlock({ text }: { text: string }) {
  return text === '' ? (
    <p className="text-slate-500 italic">No speech detected.</p>
  ) : (
    <p className="leading-relaxed whitespace-pre-wrap">{text}</p>
  );
}
