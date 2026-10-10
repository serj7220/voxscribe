import { useTranscribeMutation } from '../api/transcribe';
import { getTranscribeErrorMessage } from '../features/transcribe/errorMessages';
import { TranscribeForm } from '../features/transcribe/TranscribeForm';
import { TranscriptResult } from '../features/transcribe/TranscriptResult';

export function HomePage() {
  const transcription = useTranscribeMutation();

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
          isPending={transcription.isPending}
          onSubmit={(file) => {
            transcription.mutate(file);
          }}
          onFileChange={() => {
            transcription.reset();
          }}
        />

        {/* Always rendered: a live region announces changes only if it exists before they happen. */}
        <div aria-live="polite" className="text-sm">
          {transcription.isPending && (
            <p className="flex items-center gap-2 text-slate-600">
              <span
                aria-hidden="true"
                className="size-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700"
              />
              Transcribing… this can take up to a minute.
            </p>
          )}
          {transcription.isError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
              {getTranscribeErrorMessage(transcription.error)}
            </p>
          )}
        </div>
      </div>

      {transcription.isSuccess && <TranscriptResult result={transcription.data} />}
    </section>
  );
}
