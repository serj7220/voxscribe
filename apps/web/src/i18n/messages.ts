/**
 * The English UI strings — the one message catalogue (i18n-ready, no locale switcher yet).
 * `{name}` marks a parameter; `t()` checks the parameter names at compile time.
 *
 * Another language later = one more file typed `Record<MessageKey, string>` (same keys, same
 * parameters) and a way to pick it. Strings written before M7 Phase 6 still live in their
 * components until that phase moves them here.
 */
export const en = {
  'app.name': 'VoxScribe',
  'app.home': 'VoxScribe home',

  'nav.label': 'Main',
  'nav.transcribe': 'Transcribe',
  'nav.admin': 'Admin',
  'nav.signIn': 'Sign in',

  'footer.label': 'Site',
  'footer.privacy': 'Privacy',
  'footer.terms': 'Terms',
  'footer.source': 'Source on GitHub',

  'theme.label': 'Theme',
  'theme.system': 'System',
  'theme.light': 'Light',
  'theme.dark': 'Dark',

  'apiStatus.loading': 'Checking API…',
  'apiStatus.ok': 'API ok · {build}',
  'apiStatus.error': 'API unavailable: {message}',

  'dialog.close': 'Close',
} as const;

export type Messages = typeof en;
export type MessageKey = keyof Messages;
