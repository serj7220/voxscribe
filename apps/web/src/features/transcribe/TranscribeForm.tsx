import { zodResolver } from '@hookform/resolvers/zod';
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  ACCEPTED_AUDIO_MIME_TYPES,
  ACCEPTED_VIDEO_EXTENSIONS,
  ACCEPTED_VIDEO_MIME_TYPES,
  describeDurationLimit,
  MAX_CLIENT_VIDEO_BYTES,
  MAX_MEDIA_DURATION_SEC,
  type OutputMode,
} from '@voxscribe/shared';
import { useEffect, useId, useMemo } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { Button } from '../../components/ui/Button';
import { labelClass } from '../../components/ui/field';
import { type PlainMessageKey, t } from '../../i18n/t';
import { getDefaultTargetLang } from './defaultTargetLang';
import { FileDropzone } from './FileDropzone';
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

const submitLabel: Record<OutputMode, PlainMessageKey> = {
  transcript: 'form.submit.transcript',
  translation: 'form.submit.translation',
  summary: 'form.submit.summary',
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
  const fileErrorId = useId();
  const fileCheckingId = useId();

  // Until the server's limit is known, the hard limit — submitting waits for the real one anyway.
  const effectiveMaxDurationSec = maxDurationSec ?? MAX_MEDIA_DURATION_SEC;
  const resolver = useMemo(
    () => zodResolver(createTranscribeFormSchema(effectiveMaxDurationSec)),
    [effectiveMaxDurationSec],
  );

  const { control, register, handleSubmit, formState, getValues, trigger, resetField } = useForm<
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
        <div className="flex flex-col gap-2">
          <p className={labelClass}>{t('upload.label')}</p>
          {/* A file input can't be controlled (its value is read-only): the zone reports files. */}
          <Controller
            control={control}
            name="file"
            render={({ field: { onChange } }) => (
              <FileDropzone
                file={file}
                onFile={(next) => {
                  onChange(next);
                  onFileChange?.();
                }}
                onClear={() => {
                  // Back to "no file" without a "choose a file" error.
                  resetField('file');
                  onFileChange?.();
                }}
                accept={ACCEPT}
                limits={t('upload.formats', {
                  megabytes: MAX_FILE_MB,
                  limit: describeDurationLimit(effectiveMaxDurationSec),
                })}
                disabled={isPending}
                invalid={errors.file !== undefined}
                describedBy={
                  errors.file ? fileErrorId : isCheckingFile ? fileCheckingId : undefined
                }
              />
            )}
          />
          {errors.file && (
            <p id={fileErrorId} role="alert" className="text-sm text-danger-fg">
              {errors.file.message}
            </p>
          )}
          {isCheckingFile && !errors.file && (
            <p id={fileCheckingId} className="text-sm text-fg-subtle">
              {t('form.checkingFile')}
            </p>
          )}
        </div>

        <ModeSelector registration={register('mode', { deps: ['targetLang'] })} />

        <div className="flex flex-col gap-4 sm:flex-row">
          <LanguageSelect
            label={t('form.sourceLang')}
            includeAuto
            {...register('sourceLang', { deps: ['targetLang'] })}
          />
          {/* A target language means nothing for a transcript. The value stays in the form state
              (the schema drops it on submit), so switching modes back and forth keeps the choice. */}
          {mode !== 'transcript' && (
            <LanguageSelect
              label={mode === 'summary' ? t('form.summaryLang') : t('form.translateInto')}
              error={errors.targetLang?.message}
              {...register('targetLang')}
            />
          )}
        </div>

        <Button
          type="submit"
          variant="primary"
          disabled={
            !file || errors.file !== undefined || isCheckingFile || maxDurationSec === undefined
          }
          className="self-start px-5"
        >
          {t(submitLabel[mode])}
        </Button>
      </fieldset>
    </form>
  );
}
