import type { TranscribeResponse } from '@voxscribe/shared';
import { useEffect, useRef, useState } from 'react';

type CopyState = 'idle' | 'copied' | 'failed';

const copyLabel: Record<CopyState, string> = {
  idle: 'Copy',
  copied: 'Copied',
  failed: 'Copy failed',
};

export interface TranscriptResultProps {
  result: TranscribeResponse;
}

export function TranscriptResult({ result }: TranscriptResultProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [copyState, setCopyState] = useState<CopyState>('idle');

  // Move focus to the new content: keyboard and screen reader users land on the result
  // instead of staying on the button. This replaces a live region for the success case.
  useEffect(() => {
    headingRef.current?.focus();
  }, [result]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(result.transcript);
      setCopyState('copied');
    } catch {
      // No clipboard access (permissions, insecure context) — the text can still be selected.
      setCopyState('failed');
    }
  }

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-4">
        <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
          Transcript
        </h2>
        <button
          type="button"
          onClick={() => void handleCopy()}
          disabled={result.transcript === ''}
          className="rounded-lg border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {copyLabel[copyState]}
        </button>
      </div>
      {result.transcript === '' ? (
        <p className="text-slate-500 italic">No speech detected.</p>
      ) : (
        <p className="leading-relaxed whitespace-pre-wrap">{result.transcript}</p>
      )}
      <p className="text-xs text-slate-500">
        {result.models.transcription} · {(result.processingMs / 1000).toFixed(1)} s
      </p>
    </article>
  );
}
