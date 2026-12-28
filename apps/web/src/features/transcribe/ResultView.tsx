import {
  getLanguage,
  getSummarySource,
  type SummaryResponse,
  type TranscribeResponse,
} from '@voxscribe/shared';
import { useEffect, useRef } from 'react';

import { Card } from '../../components/ui/Card';
import { t } from '../../i18n/t';
import { formatDuration } from '../../lib/format';
import { CopyButton } from './CopyButton';
import { DownloadButtons } from './DownloadButtons';
import { SummaryPanel, SummaryView } from './SummaryPanel';
import { TextBlock } from './TextBlock';

const outputTitle = { translation: 'mode.translation', summary: 'mode.summary' } as const;

/** "2:05 · gpt-4o-transcribe · claude-sonnet-5 · 3.2 s · 1200 → 340 tokens" */
function metaLine(result: TranscribeResponse): string {
  const parts: string[] = [];
  if (result.durationSec !== undefined) {
    parts.push(formatDuration(result.durationSec));
  }
  parts.push(result.models.transcription);
  if (result.mode !== 'transcript') {
    parts.push(result.models.llm);
  }
  parts.push(t('result.seconds', { seconds: (result.processingMs / 1000).toFixed(1) }));
  if (result.mode !== 'transcript') {
    parts.push(
      t('result.tokens', { in: result.usage.llmInputTokens, out: result.usage.llmOutputTokens }),
    );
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
  /** When the result was made (ISO), for the downloaded file names. */
  finishedAt?: string | undefined;
  /** A summary made earlier (the history): shown instead of the "Summarize" button. */
  summary?: SummaryResponse | undefined;
  /** A new summary arrived. */
  onSummary?: ((summary: SummaryResponse) => void) | undefined;
}

/**
 * The output (translation or summary) first — that is what the user asked for; the transcript
 * goes into a collapsible section below it. In transcript mode the transcript is the output.
 * A transcript or a translation can be summarized on top; a recording without speech can't.
 */
export function ResultView({
  jobId,
  result,
  focusOnShow = true,
  finishedAt,
  summary,
  onSummary,
}: ResultViewProps) {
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
      ? t('mode.transcript')
      : t('result.heading', {
          mode: t(outputTitle[result.mode]),
          language: getLanguage(result.targetLang).name,
        });
  const mainText = result.mode === 'transcript' ? result.transcript : result.output;
  const canSummarize = getSummarySource(result) !== undefined && result.transcript.trim() !== '';

  return (
    <Card as="article" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
          {heading}
        </h2>
        <div className="flex flex-wrap items-center gap-1">
          <CopyButton text={mainText} what={result.mode} />
          <DownloadButtons
            result={result}
            part="output"
            finishedAt={finishedAt}
            what={result.mode}
          />
        </div>
      </div>
      <TextBlock text={mainText} />

      {summary !== undefined ? (
        <SummaryView summary={summary} />
      ) : (
        jobId !== undefined && canSummarize && <SummaryPanel jobId={jobId} onSummary={onSummary} />
      )}

      {result.mode !== 'transcript' && (
        <details className="rounded-control border border-border px-4 py-2">
          <summary className="cursor-pointer text-sm font-medium text-fg-muted hover:text-fg">
            {t('result.originalTranscript')}
          </summary>
          <div className="mt-3 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1 self-end">
              <CopyButton text={result.transcript} what="transcript" />
              <DownloadButtons
                result={result}
                part="transcript"
                finishedAt={finishedAt}
                what="transcript"
              />
            </div>
            <TextBlock text={result.transcript} />
          </div>
        </details>
      )}

      <p className="text-xs text-fg-subtle">{metaLine(result)}</p>
    </Card>
  );
}
