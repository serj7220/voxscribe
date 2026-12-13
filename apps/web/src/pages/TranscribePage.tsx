import { useMeQuery } from '../api/auth';
import { useMaxDurationSec } from '../api/config';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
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

  const cancelled = client.phase === 'cancelled' || job?.status === 'cancelled';
  const messageContext = { maxDurationSec, quotaResetsAt: quota?.resetsAt };
  let error: ErrorNotice | undefined;
  if (client.phase === 'failed') {
    error = describeTranscribeError(client.error, messageContext);
  } else if (job?.status === 'failed' && job.error) {
    error = describeJobFailure(job.error.code, messageContext);
  } else if (jobError) {
    error = describeTranscribeError(jobError, messageContext);
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-8">
      <header className="flex flex-col gap-3 text-center">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">VoxScribe</h1>
        <p className="text-lg text-fg-muted">
          Upload a video or audio file — get a transcript, a translation or a summary in any
          language.
        </p>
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
          {cancelled && <p className="text-fg-muted">Cancelled. Nothing was kept.</p>}
          {error !== undefined && (
            <Alert tone={error.tone} title={error.title} className="flex flex-col gap-1">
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
      {job?.status === 'completed' && job.result && (
        <ResultView key={job.id} jobId={job.id} result={job.result} />
      )}
    </section>
  );
}
