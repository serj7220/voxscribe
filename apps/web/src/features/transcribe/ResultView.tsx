import { getLanguage, type TranscribeResponse } from '@voxscribe/shared';
import { useEffect, useRef } from 'react';

import { CopyButton } from './CopyButton';

const outputTitle = { translation: 'Translation', summary: 'Summary' } as const;

function TextBlock({ text }: { text: string }) {
  return text === '' ? (
    <p className="text-slate-500 italic">No speech detected.</p>
  ) : (
    <p className="leading-relaxed whitespace-pre-wrap">{text}</p>
  );
}

/** "gpt-4o-transcribe · claude-sonnet-5 · 3.2 s · 1200 → 340 tokens" */
function metaLine(result: TranscribeResponse): string {
  const parts: string[] = [result.models.transcription];
  if (result.mode !== 'transcript') {
    parts.push(result.models.llm);
  }
  parts.push(`${(result.processingMs / 1000).toFixed(1)} s`);
  if (result.mode !== 'transcript') {
    parts.push(`${result.usage.llmInputTokens} → ${result.usage.llmOutputTokens} tokens`);
  }
  return parts.join(' · ');
}

export interface ResultViewProps {
  result: TranscribeResponse;
}

/**
 * The output (translation or summary) first — that is what the user asked for; the transcript
 * goes into a collapsible section below it. In transcript mode the transcript is the output.
 */
export function ResultView({ result }: ResultViewProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move focus to the new content: keyboard and screen reader users land on the result
  // instead of staying on the button. This replaces a live region for the success case.
  useEffect(() => {
    headingRef.current?.focus();
  }, [result]);

  const heading =
    result.mode === 'transcript'
      ? 'Transcript'
      : `${outputTitle[result.mode]} · ${getLanguage(result.targetLang).name}`;
  const mainText = result.mode === 'transcript' ? result.transcript : result.output;

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-4">
        <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
          {heading}
        </h2>
        <CopyButton text={mainText} what={result.mode} />
      </div>
      <TextBlock text={mainText} />

      {result.mode !== 'transcript' && (
        <details className="rounded-lg border border-slate-200 px-4 py-2">
          <summary className="cursor-pointer text-sm font-medium text-slate-700">
            Original transcript
          </summary>
          <div className="mt-3 flex flex-col gap-3">
            <div className="self-end">
              <CopyButton text={result.transcript} what="transcript" />
            </div>
            <TextBlock text={result.transcript} />
          </div>
        </details>
      )}

      <p className="text-xs text-slate-500">{metaLine(result)}</p>
    </article>
  );
}
