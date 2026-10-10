import {
  ACCEPTED_AUDIO_EXTENSIONS,
  ACCEPTED_AUDIO_MIME_TYPES,
  isAcceptedAudioFile,
  MAX_UPLOAD_BYTES,
} from '@voxscribe/shared';
import { type ChangeEvent, type SubmitEvent, useId, useState } from 'react';

import { getMessageForCode } from './errorMessages';

/** Hint for the browser's file picker; the real check is `validateAudioFile` and the API. */
const ACCEPT = [...ACCEPTED_AUDIO_EXTENSIONS, ...ACCEPTED_AUDIO_MIME_TYPES].join(',');
const MAX_UPLOAD_MB = Math.floor(MAX_UPLOAD_BYTES / (1024 * 1024));

/**
 * Same rules (and messages) as the API, checked before uploading so the user gets instant
 * feedback instead of waiting for a 25 MB upload to be rejected.
 */
function validateAudioFile(file: File): string | null {
  if (!isAcceptedAudioFile(file)) {
    return getMessageForCode('UNSUPPORTED_MEDIA_TYPE');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return getMessageForCode('FILE_TOO_LARGE');
  }
  return null;
}

export interface TranscribeFormProps {
  isPending: boolean;
  onSubmit: (file: File) => void;
  /** Called whenever the user picks another file, e.g. to clear a previous result. */
  onFileChange?: () => void;
}

export function TranscribeForm({ isPending, onSubmit, onFileChange }: TranscribeFormProps) {
  const inputId = useId();
  const errorId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    const error = selected ? validateAudioFile(selected) : null;
    setFile(error ? null : selected);
    setValidationError(error);
    onFileChange?.();
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file) {
      onSubmit(file);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label htmlFor={inputId} className="text-sm font-medium text-slate-700">
        Audio file (MP3, WAV, M4A, WebM, OGG, FLAC — up to {MAX_UPLOAD_MB} MB)
      </label>
      <input
        id={inputId}
        type="file"
        accept={ACCEPT}
        onChange={handleChange}
        disabled={isPending}
        aria-invalid={validationError !== null}
        aria-describedby={validationError ? errorId : undefined}
        className="block w-full rounded-lg border border-slate-300 bg-white text-sm text-slate-700 file:mr-4 file:border-0 file:bg-slate-100 file:px-4 file:py-2 file:text-sm file:font-medium hover:file:bg-slate-200"
      />
      {validationError && (
        <p id={errorId} role="alert" className="text-sm text-red-600">
          {validationError}
        </p>
      )}
      <button
        type="submit"
        disabled={!file || isPending}
        className="self-start rounded-lg bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-400"
      >
        Transcribe
      </button>
    </form>
  );
}
