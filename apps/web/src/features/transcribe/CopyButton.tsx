import type { OutputMode } from '@voxscribe/shared';
import { useEffect, useRef, useState } from 'react';

import { Button } from '../../components/ui/Button';
import { type PlainMessageKey, t } from '../../i18n/t';

type CopyState = 'idle' | 'copied' | 'failed';

const stateLabel: Record<CopyState, PlainMessageKey> = {
  idle: 'copy.idle',
  copied: 'copy.copied',
  failed: 'copy.failed',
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
  /** Which text is copied — screen readers hear "Copy transcript", "Copy summary". */
  what: OutputMode;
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
    <Button
      size="sm"
      onClick={() => void handleCopy()}
      disabled={text === ''}
      // Two copy buttons can be on screen: the label tells them apart for screen readers and
      // starts with the visible text, so voice control ("click Copy") still works.
      aria-label={t('copy.label', { action: t(stateLabel[state]), what: t(`result.noun.${what}`) })}
      className="shrink-0"
    >
      {t(stateLabel[state])}
    </Button>
  );
}
