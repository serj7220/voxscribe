import { getLanguage, getSummarySource, type TranscribeResponse } from '@voxscribe/shared';
import { useEffect, useRef } from 'react';

import { Card } from '../../components/ui/Card';
import { CopyButton } from './CopyButton';
import { SummaryPanel } from './SummaryPanel';
import { TextBlock } from './TextBlock';

const outputTitle = { translation: 'Translation', summary: 'Summary' } as const;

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
  /**
   * The job the result belongs to — the summary is requested for it. Without one (the demo)
   * there is no "Summarize": nothing on the server to summarize.
   */
  jobId?: string;
  result: TranscribeResponse;
  /**
   * Move the focus to the result when it appears (default): right after a job, not on a page
   * that opens with it (the demo), where it would skip what is above.
   */
  focusOnShow?: boolean;
}

/**
 * The output (translation or summary) first — that is what the user asked for; the transcript
 * goes into a collapsible section below it. In transcript mode the transcript is the output.
 * A transcript or a translation can be summarized on top; a recording without speech can't.
 */
export function ResultView({ jobId, result, focusOnShow = true }: ResultViewProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move focus to the new content: keyboard and screen reader users land on the result
  // instead of staying on the button. This replaces a live region for the success case.
  useEffect(() => {
    if (focusOnShow) {
      headingRef.current?.focus();
    }
  }, [result, focusOnShow]);

  const heading =
    result.mode === 'transcript'
      ? 'Transcript'
      : `${outputTitle[result.mode]} · ${getLanguage(result.targetLang).name}`;
  const mainText = result.mode === 'transcript' ? result.transcript : result.output;
  const canSummarize = getSummarySource(result) !== undefined && result.transcript.trim() !== '';

  return (
    <Card as="article" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
          {heading}
        </h2>
        <CopyButton text={mainText} what={result.mode} />
      </div>
      <TextBlock text={mainText} />

      {jobId !== undefined && canSummarize && <SummaryPanel jobId={jobId} />}

      {result.mode !== 'transcript' && (
        <details className="rounded-control border border-border px-4 py-2">
          <summary className="cursor-pointer text-sm font-medium text-fg-muted hover:text-fg">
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

      <p className="text-xs text-fg-subtle">{metaLine(result)}</p>
    </Card>
  );
}
