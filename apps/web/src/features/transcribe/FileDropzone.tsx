import { useDropzone } from 'react-dropzone';

import { Button } from '../../components/ui/Button';
import { cx } from '../../components/ui/cx';
import { AudioFileIcon, CloseIcon, UploadIcon, VideoFileIcon } from '../../components/ui/icons';
import { t } from '../../i18n/t';
import { formatDuration, formatFileSize } from '../../lib/format';
import { useMediaDuration } from '../media/useMediaDuration';

export interface FileDropzoneProps {
  file: File | undefined;
  /** A file was dropped or picked — valid or not: the form's schema decides and explains. */
  onFile: (file: File) => void;
  onClear: () => void;
  /** Hint for the browser's file picker (`accept` attribute). */
  accept: string;
  /** The limits line under the drop text, e.g. "… up to 500 MB and 60 minutes." */
  limits: string;
  disabled: boolean;
  invalid: boolean;
  /** Ids of the messages about the file (error, "checking…"). */
  describedBy: string | undefined;
}

/** "MP4 video" — from the MIME type, or the extension when the browser gives none. */
function describeKind(file: File): { kind: 'audio' | 'video' | undefined; label: string } {
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1];
  const format = (extension ?? file.type.split('/')[1] ?? '').toUpperCase();
  if (file.type.startsWith('video/')) {
    return { kind: 'video', label: t('upload.kind.video', { format }) };
  }
  if (file.type.startsWith('audio/')) {
    return { kind: 'audio', label: t('upload.kind.audio', { format }) };
  }
  return { kind: undefined, label: format };
}

function FilePreview({ file }: { file: File }) {
  const duration = useMediaDuration(file);
  const { kind, label } = describeKind(file);
  const KindIcon = kind === 'video' ? VideoFileIcon : AudioFileIcon;

  let durationText: string;
  if (duration.status === 'done') {
    durationText =
      duration.sec === undefined ? t('upload.durationUnknown') : formatDuration(duration.sec);
  } else {
    durationText = t('upload.durationReading');
  }

  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-subtle text-fg-muted">
        <KindIcon />
      </span>
      <div className="min-w-0">
        {/* Shown here only, in the browser: file names never leave it (not in logs, not in history). */}
        <p className="truncate font-medium text-fg" title={file.name}>
          {file.name}
        </p>
        <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
          <div className="flex gap-1">
            <dt className="sr-only">{t('upload.type')}</dt>
            <dd>{label}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="sr-only">{t('upload.size')}</dt>
            <dd className="tabular-nums">{formatFileSize(file.size)}</dd>
          </div>
          <div className="flex gap-1">
            <dt>{t('upload.duration')}:</dt>
            <dd className="tabular-nums">{durationText}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

/**
 * The file picker: drop a file anywhere on the zone, or use the button (keyboard: Tab + Enter).
 * The zone itself is not focusable — one real button is a clearer keyboard path than a focusable
 * `div` with a made-up role, and it can't nest the "Remove" button inside another control.
 *
 * Validation is not done here: every file goes to the form, whose zod schema gives the message
 * (type, size, duration) — the same rules and words as the API.
 */
export function FileDropzone({
  file,
  onFile,
  onClear,
  accept,
  limits,
  disabled,
  invalid,
  describedBy,
}: FileDropzoneProps) {
  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    multiple: false,
    disabled,
    noClick: true,
    noKeyboard: true,
    onDrop: (accepted, rejected) => {
      // `multiple: false` rejects a drop of several files as a whole: take the first one.
      const dropped = accepted[0] ?? rejected[0]?.file;
      if (dropped) {
        onFile(dropped);
      }
    },
  });

  return (
    <div
      {...getRootProps({
        // A click on the empty area opens the picker too; the buttons handle their own clicks.
        onClick: (event) => {
          if (!(event.target instanceof Element && event.target.closest('button'))) {
            open();
          }
        },
      })}
      className={cx(
        'rounded-card border-2 border-dashed p-5 transition-colors motion-reduce:transition-none',
        isDragActive ? 'border-accent bg-accent-subtle' : 'border-border-strong bg-surface',
        invalid && !isDragActive && 'border-danger',
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
      )}
    >
      <input
        {...getInputProps({
          accept,
          'aria-label': t('upload.label'),
          'aria-invalid': invalid,
          'aria-describedby': describedBy,
        })}
      />

      {file === undefined ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-subtle text-fg-muted">
            <UploadIcon className="size-6" />
          </span>
          <p className="font-medium text-fg">
            {isDragActive ? t('upload.dropNow') : t('upload.dropHere')}
          </p>
          <p className="text-sm text-fg-subtle">{t('upload.or')}</p>
          <Button
            variant="primary"
            onClick={open}
            disabled={disabled}
            aria-describedby={describedBy}
          >
            {t('upload.choose')}
          </Button>
          <p className="text-sm text-fg-subtle">{limits}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <FilePreview file={file} />
          <div className="flex shrink-0 gap-2">
            <Button size="sm" onClick={open} disabled={disabled} aria-describedby={describedBy}>
              {t('upload.replace')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={onClear}
              disabled={disabled}
              aria-label={t('upload.clearLabel', { name: file.name })}
            >
              <CloseIcon className="size-4" />
              {t('upload.clear')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
