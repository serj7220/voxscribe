import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import themeInitScript from '../../public/theme-init.js?raw';
import { readThemePreference, saveThemePreference, THEME_STORAGE_KEY } from './theme';
import { ThemeToggle } from './ThemeToggle';

/** jsdom has no `matchMedia`: a stand-in whose answer the test can flip. */
function fakeSystemTheme(prefersDark: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    get matches() {
      return prefersDark;
    },
    addEventListener: (_type: 'change', listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: 'change', listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', () => query);
  return {
    change(dark: boolean) {
      prefersDark = dark;
      listeners.forEach((listener) => {
        listener();
      });
    },
  };
}

const isDark = () => document.documentElement.classList.contains('dark');

function runThemeInitScript() {
  // The script is served as a plain file, outside the bundle; run its exact text.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- our own file, not user input
  const run = new Function(themeInitScript) as () => void;
  run();
}

afterEach(() => {
  document.documentElement.classList.remove('dark');
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('theme-init.js (before the app starts)', () => {
  it('follows the system when nothing is saved', () => {
    fakeSystemTheme(true);
    runThemeInitScript();
    expect(isDark()).toBe(true);
  });

  it('applies a saved choice over the system', () => {
    fakeSystemTheme(true);
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    runThemeInitScript();
    expect(isDark()).toBe(false);
  });

  it('falls back to the system when storage is blocked', () => {
    fakeSystemTheme(true);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    runThemeInitScript();
    expect(isDark()).toBe(true);
  });
});

describe('theme preference storage', () => {
  it('reads an unknown value as system', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    expect(readThemePreference()).toBe('system');
  });

  it('never throws when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    expect(readThemePreference()).toBe('system');
    expect(() => {
      saveThemePreference('dark');
    }).not.toThrow();
  });

  it('clears the key for system, the default', () => {
    saveThemePreference('dark');
    saveThemePreference('system');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });
});

describe('ThemeToggle', () => {
  it('applies and remembers the chosen theme', () => {
    fakeSystemTheme(false);
    render(<ThemeToggle />);

    expect(screen.getByRole('radio', { name: 'System' })).toHaveProperty('checked', true);
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));

    expect(isDark()).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(screen.getByRole('radio', { name: 'Dark' })).toHaveProperty('checked', true);
  });

  it('starts from the saved choice', () => {
    fakeSystemTheme(true);
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    render(<ThemeToggle />);

    expect(screen.getByRole('radio', { name: 'Light' })).toHaveProperty('checked', true);
    expect(isDark()).toBe(false);
  });

  it('follows the system while System is chosen, and only then', () => {
    const system = fakeSystemTheme(false);
    render(<ThemeToggle />);
    expect(isDark()).toBe(false);

    act(() => {
      system.change(true);
    });
    expect(isDark()).toBe(true);

    fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    act(() => {
      system.change(true);
    });
    expect(isDark()).toBe(false);
  });

  it('is a labelled group', () => {
    fakeSystemTheme(false);
    render(<ThemeToggle />);
    expect(screen.getByRole('group', { name: 'Theme' })).toBeDefined();
  });
});
