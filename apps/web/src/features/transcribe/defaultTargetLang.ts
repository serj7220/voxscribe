import { type LanguageCode, LanguageCodeSchema } from '@voxscribe/shared';

/**
 * The first of the browser's preferred languages that the app supports (`de-AT` → `de`),
 * else English. `navigator.languages` starts with `navigator.language` and adds the user's
 * other preferences, so a German UI with Russian as the second choice still finds a match.
 */
export function getDefaultTargetLang(
  preferred: readonly string[] = navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language],
): LanguageCode {
  for (const tag of preferred) {
    const result = LanguageCodeSchema.safeParse(tag.split('-')[0]?.toLowerCase());
    if (result.success) {
      return result.data;
    }
  }
  return 'en';
}
