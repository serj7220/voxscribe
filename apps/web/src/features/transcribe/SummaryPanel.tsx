import { getLanguage, type SummaryResponse } from '@voxscribe/shared';
import { type RefObject, useEffect, useRef } from 'react';

import { useSummaryMutation } from '../../api/jobs';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { t } from '../../i18n/t';
import { CopyButton } from './CopyButton';
import { getSummaryErrorMessage } from './errorMessages';
import { TextBlock } from './TextBlock';

export interface SummaryViewProps {
  summary: SummaryResponse;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}

/** A summary under its result — a new one, or one kept in the history. */
export function SummaryView({ summary: { lang, summary }, headingRef }: SummaryViewProps) {
  return (
    <section className="flex flex-col gap-3 rounded-control border border-border bg-subtle p-4">
      <div className="flex items-center justify-between gap-4">
        <h3 ref={headingRef} tabIndex={-1} className="font-semibold outline-none">
          {lang === 'auto'
            ? t('summary.title')
            : t('summary.titleIn', { language: getLanguage(lang).name })}
        </h3>
        <CopyButton text={summary} what="summary" />
      </div>
      <TextBlock text={summary} />
    </section>
  );
}

export interface SummaryPanelProps {
  jobId: string;
  /** A summary arrived — e.g. to keep it in the history with its result. */
  onSummary?: ((summary: SummaryResponse) => void) | undefined;
}

/**
 * "Summarize" on a finished transcript or translation: one request, the summary below the
 * result. The server decides what to summarize and in which language (`getSummarySource`).
 */
export function SummaryPanel({ jobId, onSummary }: SummaryPanelProps) {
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
    return <SummaryView summary={summary.data} headingRef={headingRef} />;
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        onClick={() => {
          summary.mutate(undefined, {
            onSuccess: (data) => {
              onSummary?.(data);
            },
          });
        }}
        disabled={summary.isPending}
        className="self-start disabled:cursor-wait"
      >
        {summary.isPending ? t('summary.pending') : t('summary.action')}
      </Button>
      {/* Always rendered: a live region announces changes only if it exists before they happen. */}
      <div aria-live="polite" className="sr-only">
        {summary.isPending ? t('summary.pending') : ''}
      </div>
      {summary.isError && (
        <Alert tone="error" role="alert">
          {getSummaryErrorMessage(summary.error)}
        </Alert>
      )}
    </div>
  );
}
