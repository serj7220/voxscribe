import { useMeQuery } from '../api/auth';
import { useMaxDurationSec } from '../api/config';
import { getMessageForCode, getTranscribeErrorMessage } from '../features/transcribe/errorMessages';
import { buildProgressSteps, describeActiveStep } from '../features/transcribe/progress-steps';
import { ProgressStepper } from '../features/transcribe/ProgressStepper';
import { ResultView } from '../features/transcribe/ResultView';
import { TranscribeForm } from '../features/transcribe/TranscribeForm';
import { useTranscribeJob } from '../features/transcribe/useTranscribeJob';

export interface HomePageProps {
  /** Tests switch browser extraction off (jsdom has no ffmpeg.wasm). */
  canExtractInBrowser?: boolean;
}

export function HomePage({ canExtractInBrowser }: HomePageProps = {}) {
  const maxDurationSec = useMaxDurationSec();
  const quota = useMeQuery().data?.quota;
  const transcription = useTranscribeJob({
    maxDurationSec,
    quota,
    ...(canExtractInBrowser !== undefined && { canExtractInBrowser }),
  });
  const { client, run, job, jobError, isActive } = transcription;
  const steps = buildProgressSteps(client, run, job);

  const cancelled = client.phase === 'cancelled' || job?.status === 'cancelled';
  const messageContext = { maxDurationSec, quotaResetsAt: quota?.resetsAt };
  let errorMessage: string | undefined;
  if (client.phase === 'failed') {
    errorMessage = getTranscribeErrorMessage(client.error, messageContext);
  } else if (job?.status === 'failed' && job.error) {
    errorMessage = getMessageForCode(job.error.code, messageContext);
  } else if (jobError) {
    errorMessage = getTranscribeErrorMessage(jobError, messageContext);
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-8">
      <header className="flex flex-col gap-3 text-center">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">VoxScribe</h1>
        <p className="text-lg text-slate-600">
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

        {steps && <ProgressStepper steps={steps} />}

        {isActive && (
          <button
            type="button"
            onClick={transcription.cancel}
            className="self-start rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
        )}

        {/* Always rendered: a live region announces changes only if it exists before they happen. */}
        <div aria-live="polite" className="text-sm">
          {steps && <span className="sr-only">{describeActiveStep(steps)}</span>}
          {cancelled && <p className="text-slate-600">Cancelled. Nothing was kept.</p>}
          {errorMessage !== undefined && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
              {errorMessage}
            </p>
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
