import { zodResolver } from '@hookform/resolvers/zod';
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  ACCEPTED_AUDIO_MIME_TYPES,
  ACCEPTED_VIDEO_EXTENSIONS,
  ACCEPTED_VIDEO_MIME_TYPES,
  MAX_CLIENT_VIDEO_BYTES,
  MAX_MEDIA_DURATION_SEC,
  type OutputMode,
} from '@voxscribe/shared';
import { useEffect, useId, useMemo } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { getDefaultTargetLang } from './defaultTargetLang';
import {
  createTranscribeFormSchema,
  type TranscribeFormInput,
  type TranscribeFormValues,
} from './formSchema';
import { LanguageSelect } from './LanguageSelect';
import { ModeSelector } from './ModeSelector';

/** Hint for the browser's file picker; the real check is the form schema and the API. */
const ACCEPT = [
  ...ACCEPTED_AUDIO_EXTENSIONS,
  ...ACCEPTED_AUDIO_MIME_TYPES,
  ...ACCEPTED_VIDEO_EXTENSIONS,
  ...ACCEPTED_VIDEO_MIME_TYPES,
].join(',');
const MAX_FILE_MB = Math.floor(MAX_CLIENT_VIDEO_BYTES / (1024 * 1024));

const submitLabel: Record<OutputMode, string> = {
  transcript: 'Transcribe',
  translation: 'Translate',
  summary: 'Summarize',
};

export interface TranscribeFormProps {
  isPending: boolean;
  /**
   * The server's duration limit (`GET /api/config`); `undefined` while it loads — the file can
   * be chosen, but not sent until the limit is known.
   */
  maxDurationSec: number | undefined;
  onSubmit: (values: TranscribeFormValues) => void;
  /** Called whenever the user picks another file, e.g. to clear a previous result. */
  onFileChange?: () => void;
}

export function TranscribeForm({
  isPending,
  maxDurationSec,
  onSubmit,
  onFileChange,
}: TranscribeFormProps) {
  const fileInputId = useId();
  const fileErrorId = useId();

  // Until the server's limit is known, the hard limit — submitting waits for the real one anyway.
  const effectiveMaxDurationSec = maxDurationSec ?? MAX_MEDIA_DURATION_SEC;
  const resolver = useMemo(
    () => zodResolver(createTranscribeFormSchema(effectiveMaxDurationSec)),
    [effectiveMaxDurationSec],
  );

  const { control, register, handleSubmit, formState, getValues, trigger } = useForm<
    TranscribeFormInput,
    unknown,
    TranscribeFormValues
  >({
    resolver,
    // Validate as the user goes, like the M1 form did for the file.
    mode: 'onChange',
    defaultValues: { sourceLang: 'auto', mode: 'transcript', targetLang: getDefaultTargetLang() },
  });
  const { errors } = formState;
  // The duration check reads the file's metadata: usually milliseconds, at most a few seconds.
  const isCheckingFile = formState.validatingFields.file === true;
  // The input type allows `undefined` (the schema has a default); the form always holds one.
  const mode: OutputMode = useWatch({ control, name: 'mode' }) ?? 'transcript';
  // Typed as `File` by the schema, but there is none until the user picks one. A plain
  // annotation would be narrowed back to `File` by the assignment, so widen explicitly.
  const file = useWatch({ control, name: 'file' }) as File | undefined;

  // A file chosen before the limit arrived (or under another one) is checked again against it.
  // Only a new limit re-runs the check (a new file is validated by the form itself), so the file
  // is read here rather than being a dependency.
  useEffect(() => {
    if (getValues('file') instanceof File) {
      void trigger('file');
    }
  }, [effectiveMaxDurationSec, getValues, trigger]);

  return (
    <form onSubmit={(event) => void handleSubmit(onSubmit)(event)} noValidate>
      {/* A disabled fieldset disables every control inside it while the request runs. */}
      <fieldset disabled={isPending} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <label htmlFor={fileInputId} className="text-sm font-medium text-slate-700">
            Audio or video file (MP3, WAV, M4A, OGG, FLAC, MP4, MOV, WebM, MKV — up to {MAX_FILE_MB}{' '}
            MB)
          </label>
          {/* A file input can't be controlled (its value is read-only), so only onChange is wired. */}
          <Controller
            control={control}
            name="file"
            render={({ field: { name, onBlur, onChange, ref } }) => (
              <input
                id={fileInputId}
                ref={ref}
                name={name}
                type="file"
                accept={ACCEPT}
                onBlur={onBlur}
                onChange={(event) => {
                  onChange(event.target.files?.[0]);
                  onFileChange?.();
                }}
                aria-invalid={errors.file !== undefined}
                aria-describedby={errors.file ? fileErrorId : undefined}
                className="block w-full rounded-lg border border-slate-300 bg-white text-sm text-slate-700 file:mr-4 file:border-0 file:bg-slate-100 file:px-4 file:py-2 file:text-sm file:font-medium hover:file:bg-slate-200"
              />
            )}
          />
          {errors.file && (
            <p id={fileErrorId} role="alert" className="text-sm text-red-600">
              {errors.file.message}
            </p>
          )}
          {isCheckingFile && !errors.file && (
            <p className="text-sm text-slate-500">Checking the file…</p>
          )}
        </div>

        <ModeSelector registration={register('mode', { deps: ['targetLang'] })} />

        <div className="flex flex-col gap-4 sm:flex-row">
          <LanguageSelect
            label="Spoken language"
            includeAuto
            {...register('sourceLang', { deps: ['targetLang'] })}
          />
          {/* A target language means nothing for a transcript. The value stays in the form state
              (the schema drops it on submit), so switching modes back and forth keeps the choice. */}
          {mode !== 'transcript' && (
            <LanguageSelect
              label={mode === 'summary' ? 'Summary language' : 'Translate into'}
              error={errors.targetLang?.message}
              {...register('targetLang')}
            />
          )}
        </div>

        <button
          type="submit"
          disabled={
            !file || errors.file !== undefined || isCheckingFile || maxDurationSec === undefined
          }
          className="self-start rounded-lg bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          {submitLabel[mode]}
        </button>
      </fieldset>
    </form>
  );
}
