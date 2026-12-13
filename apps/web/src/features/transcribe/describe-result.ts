import { getLanguage, type TranscribeResponse } from '@voxscribe/shared';

import { t } from '../../i18n/t';

/**
 * "Summary · English → German"; a transcript names only the spoken language. Used by the demo,
 * the history and the downloaded files.
 */
export function describeResult(result: TranscribeResponse): string {
  const source =
    result.sourceLang === 'auto' ? t('result.autoLanguage') : getLanguage(result.sourceLang).name;
  if (result.mode === 'transcript') {
    return t('result.mode.transcript', { source });
  }
  const target = getLanguage(result.targetLang).name;
  return t(result.mode === 'summary' ? 'result.mode.summary' : 'result.mode.translation', {
    source,
    target,
  });
}
