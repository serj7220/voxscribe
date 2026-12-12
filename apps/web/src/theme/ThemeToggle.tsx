import { useId } from 'react';

import type { MessageKey } from '../i18n/messages';
import { t } from '../i18n/t';
import { THEME_PREFERENCES, type ThemePreference, useThemePreference } from './theme';

const labelKey = {
  system: 'theme.system',
  light: 'theme.light',
  dark: 'theme.dark',
} as const satisfies Record<ThemePreference, MessageKey>;

/** 16 px outline icons; decorative — each option has its name as text for screen readers. */
function ThemeIcon({ theme }: { theme: ThemePreference }) {
  const common = {
    'aria-hidden': true,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className: 'size-4',
  } as const;
  switch (theme) {
    case 'system':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </svg>
      );
    case 'light':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      );
    case 'dark':
      return (
        <svg {...common}>
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        </svg>
      );
  }
}

/**
 * System / Light / Dark as a radio group: one Tab stop, arrow keys switch, and the browser
 * announces "Theme, Dark, 3 of 3" — no ARIA of our own needed.
 */
export function ThemeToggle() {
  const [preference, choose] = useThemePreference();
  const name = useId();

  return (
    <fieldset className="flex rounded-control border border-border bg-surface p-0.5">
      <legend className="sr-only">{t('theme.label')}</legend>
      {THEME_PREFERENCES.map((value) => (
        <label
          key={value}
          title={t(labelKey[value])}
          className="flex cursor-pointer items-center rounded-md p-1.5 text-fg-subtle hover:text-fg has-checked:bg-subtle has-checked:text-fg has-focus-visible:outline-2 has-focus-visible:outline-focus"
        >
          <input
            type="radio"
            name={name}
            value={value}
            checked={preference === value}
            onChange={() => {
              choose(value);
            }}
            className="sr-only"
          />
          <ThemeIcon theme={value} />
          <span className="sr-only">{t(labelKey[value])}</span>
        </label>
      ))}
    </fieldset>
  );
}
