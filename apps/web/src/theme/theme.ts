import { useCallback, useEffect, useState } from 'react';

/** Kept in sync with `public/theme-init.js`, which applies the theme before the first paint. */
export const THEME_STORAGE_KEY = 'vx-theme';

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** `undefined` where the browser (or jsdom) has no `matchMedia`. */
function darkQuery(): MediaQueryList | undefined {
  return typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : undefined;
}

/** The saved choice; `system` when there is none or storage is blocked (private mode, policy). */
export function readThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}

/** Remembers the choice; `system` is the default, so it clears the key. Never throws. */
export function saveThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference);
    }
  } catch {
    // Not remembered — the theme still applies to this page.
  }
}

export function applyTheme(preference: ThemePreference): void {
  const dark = preference === 'dark' || (preference === 'system' && darkQuery()?.matches === true);
  document.documentElement.classList.toggle('dark', dark);
}

/**
 * The theme choice for the toggle: applied at once, remembered in this browser, and — on
 * `system` — following the operating system when it switches (e.g. at sunset).
 */
export function useThemePreference(): [ThemePreference, (preference: ThemePreference) => void] {
  const [preference, setPreference] = useState(readThemePreference);

  useEffect(() => {
    applyTheme(preference);
    if (preference !== 'system') {
      return undefined;
    }
    const query = darkQuery();
    const follow = () => {
      applyTheme('system');
    };
    query?.addEventListener('change', follow);
    return () => {
      query?.removeEventListener('change', follow);
    };
  }, [preference]);

  const choose = useCallback((next: ThemePreference) => {
    saveThemePreference(next);
    setPreference(next);
  }, []);

  return [preference, choose];
}
