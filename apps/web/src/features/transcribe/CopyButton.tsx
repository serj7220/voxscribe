import { useEffect, useRef, useState } from 'react';

type CopyState = 'idle' | 'copied' | 'failed';

const stateLabel: Record<CopyState, string> = {
  idle: 'Copy',
  copied: 'Copied',
  failed: 'Copy failed',
};

/** How long "Copied" / "Copy failed" stays before the button reads "Copy" again. */
export const COPY_FEEDBACK_MS = 2000;

interface Feedback {
  state: Exclude<CopyState, 'idle'>;
  /** The text the feedback is about: once the button gets another text, it reads "Copy" again. */
  text: string;
}

export interface CopyButtonProps {
  text: string;
  /** What is copied, e.g. `transcript` — screen readers hear "Copy transcript". */
  what: string;
}

export function CopyButton({ text, what }: CopyButtonProps) {
  const [feedback, setFeedback] = useState<Feedback>();
  // A ref, not an effect keyed on the state: a second click while "Copied" is shown doesn't
  // change the state, but must still restart the countdown.
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    return () => {
      clearTimeout(resetTimer.current);
    };
  }, []);

  // Derived instead of reset in an effect: a new text (e.g. a new result) never shows the
  // feedback of the old one, not even for one render.
  const state: CopyState = feedback?.text === text ? feedback.state : 'idle';

  function showFeedback(newState: Feedback['state']) {
    setFeedback({ state: newState, text });
    clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => {
      setFeedback(undefined);
    }, COPY_FEEDBACK_MS);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      showFeedback('copied');
    } catch {
      // No clipboard access (permissions, insecure context) — the text can still be selected.
      showFeedback('failed');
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
