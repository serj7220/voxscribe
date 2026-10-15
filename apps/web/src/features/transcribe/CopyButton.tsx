import { useState } from 'react';

type CopyState = 'idle' | 'copied' | 'failed';

const stateLabel: Record<CopyState, string> = {
  idle: 'Copy',
  copied: 'Copied',
  failed: 'Copy failed',
};

export interface CopyButtonProps {
  text: string;
  /** What is copied, e.g. `transcript` — screen readers hear "Copy transcript". */
  what: string;
}

export function CopyButton({ text, what }: CopyButtonProps) {
  const [state, setState] = useState<CopyState>('idle');

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      // No clipboard access (permissions, insecure context) — the text can still be selected.
      setState('failed');
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      disabled={text === ''}
      // Two copy buttons can be on screen: the label tells them apart for screen readers and
      // starts with the visible text, so voice control ("click Copy") still works.
      aria-label={`${stateLabel[state]} ${what}`}
      className="shrink-0 rounded-lg border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {stateLabel[state]}
    </button>
  );
}
