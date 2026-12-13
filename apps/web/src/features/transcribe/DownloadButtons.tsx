import type { TranscribeResponse } from '@voxscribe/shared';

import { Button } from '../../components/ui/Button';
import { t } from '../../i18n/t';
import { buildDownload, type DownloadFormat, type DownloadPart, saveFile } from './download';

export interface DownloadButtonsProps {
  result: TranscribeResponse;
  part: DownloadPart;
  /** When the result was made (ISO) — part of the file name; now if unknown (the demo). */
  finishedAt?: string | undefined;
  /** What is downloaded, e.g. `translation` — screen readers hear "Download the translation as …". */
  what: string;
}

const formats: { format: DownloadFormat; label: string; key: 'download.txt' | 'download.md' }[] = [
  { format: 'txt', label: '.txt', key: 'download.txt' },
  { format: 'md', label: '.md', key: 'download.md' },
];

/** ".txt" and ".md" next to the copy button. */
export function DownloadButtons({ result, part, finishedAt, what }: DownloadButtonsProps) {
  return (
    <>
      {formats.map(({ format, label, key }) => (
        <Button
          key={format}
          size="sm"
          variant="ghost"
          aria-label={t(key, { what })}
          onClick={() => {
            saveFile(
              buildDownload(
                result,
                part,
                format,
                finishedAt === undefined ? new Date() : new Date(finishedAt),
              ),
            );
          }}
        >
          {label}
        </Button>
      ))}
    </>
  );
}
