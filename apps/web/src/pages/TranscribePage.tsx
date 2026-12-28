import { useEffect, useRef } from 'react';

import { useMeQuery } from '../api/auth';
import { useMaxDurationSec } from '../api/config';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { useSaveSummaryToHistory, useSaveToHistory } from '../features/history/useHistory';
import {
  describeJobFailure,
  describeTranscribeError,
  type ErrorNotice,
} from '../features/transcribe/error-notice';
import { buildProgressSteps, describeActiveStep } from '../features/transcribe/progress-steps';
import { ProgressStepper } from '../features/transcribe/ProgressStepper';
import { ResultView } from '../features/transcribe/ResultView';
import { TranscribeForm } from '../features/transcribe/TranscribeForm';
import { useTranscribeJob } from '../features/transcribe/useTranscribeJob';
import { t } from '../i18n/t';

export interface TranscribePageProps {
  /** Tests switch browser extraction off (jsdom has no ffmpeg.wasm). */
  canExtractInBrowser?: boolean;
}

export function TranscribePage({ canExtractInBrowser }: TranscribePageProps = {}) {
  const maxDurationSec = useMaxDurationSec();
  const quota = useMeQuery().data?.quota;
  const transcription = useTranscribeJob({
    maxDurationSec,
    quota,
    ...(canExtractInBrowser !== undefined && { canExtractInBrowser }),
  });
  const { client, run, job, jobError, isActive, startedAt } = transcription;
  const steps = buildProgressSteps(client, run, job);

  // Every finished result goes into the local history (a failure there is silent: the history
  // page says it is unavailable). Saving the same job again is harmless — one entry per job.
  const { mutate: saveToHistory } = useSaveToHistory();
  const { mutate: saveSummaryToHistory } = useSaveSummaryToHistory();
  const completed = job?.status === 'completed' ? job : undefined;
  useEffect(() => {
    if (completed?.result) {
      // The browser's time: the 'completed' event carries none, and the snapshot's `updatedAt`
      // is from before it.
      saveToHistory({
        id: completed.id,
        savedAt: new Date().toISOString(),
        result: completed.result,
      });
    }
  }, [completed, saveToHistory]);

  const cancelled = client.phase === 'cancelled' || job?.status === 'cancelled';
  const messageContext = { maxDurationSec, quotaResetsAt: quota?.resetsAt };
  // What failed — a stable object per failure, so the focus moves once, not on every render.
  const failure =
    client.phase === 'failed' ? client.error : job?.status === 'failed' ? job.error : jobError;
  let error: ErrorNotice | undefined;
  if (client.phase === 'failed') {
    error = describeTranscribeError(client.error, messageContext);
  } else if (job?.status === 'failed' && job.error) {
    error = describeJobFailure(job.error.code, messageContext);
  } else if (jobError) {
    error = describeTranscribeError(jobError, messageContext);
  }

  // The form is disabled while a job runs, so the focus is lost by the time it fails: move it to
  // the message, as to a result, so a keyboard user carries on from there ("Try again" is next).
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (failure) {
      errorRef.current?.focus();
    }
  }, [failure]);

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-8">
      <header className="flex flex-col gap-3 text-center">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{t('app.name')}</h1>
        <p className="text-lg text-fg-muted">{t('transcribe.lead')}</p>
      </header>

      <div className="flex flex-col gap-4">
        <TranscribeForm
          isPending={isActive}
          maxDurationSec={maxDurationSec}
          onSubmit={transcription.start}
          onFileChange={transcription.reset}
        />

        {/* Keyed by the run: a new run starts its clock from zero. */}
        {steps && startedAt !== undefined && (
          <ProgressStepper
            key={startedAt}
            steps={steps}
            startedAt={startedAt}
            running={isActive}
            onCancel={transcription.cancel}
          />
        )}

        {/* Always rendered: a live region announces changes only if it exists before they happen. */}
        <div aria-live="polite" className="text-sm">
          {steps && <span className="sr-only">{describeActiveStep(steps)}</span>}
          {cancelled && <p className="text-fg-muted">{t('progress.cancelled')}</p>}
          {error !== undefined && (
            <Alert
              ref={errorRef}
              tabIndex={-1}
              tone={error.tone}
              title={error.title}
              className="flex flex-col gap-1 outline-none"
            >
              <p>{error.message}</p>
              {error.canRetry && (
                <Button size="sm" onClick={transcription.retry} className="mt-2 self-start">
                  {t('error.tryAgain')}
                </Button>
              )}
            </Alert>
          )}
        </div>
      </div>

      {/* Keyed by the job: a new result starts with a fresh summary panel (and aborts the old request). */}
      {completed?.result && (
        <ResultView
          key={completed.id}
          jobId={completed.id}
          result={completed.result}
          onSummary={(summary) => {
            saveSummaryToHistory({ id: completed.id, summary });
          }}
        />
      )}
    </section>
  );
}
