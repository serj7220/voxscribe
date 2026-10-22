import { getLanguage } from '@voxscribe/shared';
import { useEffect, useRef } from 'react';

import { useSummaryMutation } from '../../api/jobs';
import { CopyButton } from './CopyButton';
import { getSummaryErrorMessage } from './errorMessages';
import { TextBlock } from './TextBlock';

export interface SummaryPanelProps {
  jobId: string;
}

/**
 * "Summarize" on a finished transcript or translation: one request, the summary below the
 * result. The server decides what to summarize and in which language (`getSummarySource`).
 */
export function SummaryPanel({ jobId }: SummaryPanelProps) {
  const summary = useSummaryMutation(jobId);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Same as the result itself: the new content gets the focus, so keyboard and screen reader
  // users land on it instead of on a button that has just disappeared.
  useEffect(() => {
    if (summary.data) {
      headingRef.current?.focus();
    }
  }, [summary.data]);

  if (summary.data) {
    const { lang, summary: text } = summary.data;
    return (
      <section className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
        <div className="flex items-center justify-between gap-4">
          <h3 ref={headingRef} tabIndex={-1} className="font-semibold outline-none">
            {lang === 'auto' ? 'Summary' : `Summary · ${getLanguage(lang).name}`}
          </h3>
          <CopyButton text={text} what="summary" />
        </div>
        <TextBlock text={text} />
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => {
          summary.mutate();
        }}
        disabled={summary.isPending}
        className="self-start rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
      >
        {summary.isPending ? 'Summarizing…' : 'Summarize'}
      </button>
      {/* Always rendered: a live region announces changes only if it exists before they happen. */}
      <div aria-live="polite" className="sr-only">
        {summary.isPending ? 'Summarizing…' : ''}
      </div>
      {summary.isError && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {getSummaryErrorMessage(summary.error)}
        </p>
      )}
    </div>
  );
}
