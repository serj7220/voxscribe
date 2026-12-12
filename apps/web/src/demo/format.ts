import { getLanguage, type TranscribeResponse } from '@voxscribe/shared';

import { t } from '../i18n/t';

/** `185.4` → `3:05`. */
export function formatDuration(sec: number): string {
  const total = Math.round(sec);
  return `${String(Math.floor(total / 60))}:${String(total % 60).padStart(2, '0')}`;
}

/** "Summary · English → German"; a transcript names only the spoken language. */
export function describeDemoMode(result: TranscribeResponse): string {
  const source =
    result.sourceLang === 'auto' ? t('demo.autoLanguage') : getLanguage(result.sourceLang).name;
  if (result.mode === 'transcript') {
    return t('demo.mode.transcript', { source });
  }
  const target = getLanguage(result.targetLang).name;
  return t(result.mode === 'summary' ? 'demo.mode.summary' : 'demo.mode.translation', {
    source,
    target,
  });
}
