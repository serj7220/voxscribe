import { t } from '../i18n/t';

const KB = 1024;
const MB = 1024 * KB;

/** `185.4` → `3:05`, `5145` → `1:25:45`. */
export function formatDuration(sec: number): string {
  const total = Math.round(sec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0
    ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${String(minutes)}:${seconds}`;
}

/** `5_880_000` → `5.6 MB`, `18_900` → `18 KB` — binary units, like the size limits. */
export function formatFileSize(bytes: number): string {
  if (bytes >= MB) {
    const mb = bytes / MB;
    return t('unit.megabytes', { value: mb >= 100 ? mb.toFixed(0) : mb.toFixed(1) });
  }
  return t('unit.kilobytes', { value: Math.max(1, Math.round(bytes / KB)) });
}

/** An ISO time in the viewer's own time zone, e.g. `30 Nov 2026, 10:15`. */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
