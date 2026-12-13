import { getLanguage, type TranscribeResponse } from '@voxscribe/shared';

import { t } from '../../i18n/t';
import { formatDuration } from '../../lib/format';
import { describeResult } from './describe-result';

/** The text the user asked for, or the transcript under it (a translation or a summary). */
export type DownloadPart = 'output' | 'transcript';
export type DownloadFormat = 'txt' | 'md';

export interface DownloadFile {
  fileName: string;
  content: string;
  mimeType: string;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `2026-12-13`, in the user's own time. */
const localDate = (date: Date) =>
  `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** `14:32`, in the user's own time. */
const localTime = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

function title(result: TranscribeResponse, part: DownloadPart): string {
  if (part === 'output' || result.mode === 'transcript') {
    return describeResult(result);
  }
  const source =
    result.sourceLang === 'auto' ? t('result.autoLanguage') : getLanguage(result.sourceLang).name;
  return t('result.mode.transcript', { source });
}

/**
 * A result as a file. The name comes from the date and the mode only — never from the uploaded
 * file's name, which the browser keeps to itself (`voxscribe-2026-12-13-1432-translation.md`).
 * Markdown adds a heading and a line with the date and length; the text goes in as it is.
 */
export function buildDownload(
  result: TranscribeResponse,
  part: DownloadPart,
  format: DownloadFormat,
  finishedAt: Date,
): DownloadFile {
  const text =
    part === 'output' && result.mode !== 'transcript' ? result.output : result.transcript;
  const what =
    part === 'transcript' && result.mode !== 'transcript'
      ? `${result.mode}-transcript`
      : result.mode;
  const time = localTime(finishedAt);
  const fileName = `voxscribe-${localDate(finishedAt)}-${time.replace(':', '')}-${what}.${format}`;

  if (format === 'txt') {
    return { fileName, content: `${text}\n`, mimeType: 'text/plain;charset=utf-8' };
  }
  const details = ['VoxScribe', `${localDate(finishedAt)} ${time}`];
  if (result.durationSec !== undefined) {
    details.push(formatDuration(result.durationSec));
  }
  return {
    fileName,
    content: `# ${title(result, part)}\n\n_${details.join(' · ')}_\n\n${text}\n`,
    mimeType: 'text/markdown;charset=utf-8',
  };
}

/** Hands the file to the browser's download: a temporary object URL on a clicked link. */
export function saveFile({ fileName, content, mimeType }: DownloadFile): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // After the click has started the download; revoking at once can cancel it in some browsers.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}
