import { describe, expect, it } from 'vitest';

import { t } from './t';

describe('t', () => {
  it('returns a message without parameters as it is', () => {
    expect(t('nav.admin')).toBe('Admin');
  });

  it('fills in the parameters', () => {
    expect(t('apiStatus.error', { message: 'Service unavailable' })).toBe(
      'API unavailable: Service unavailable',
    );
    expect(t('apiStatus.ok', { build: 'dd00bcf' })).toBe('API ok · dd00bcf');
  });

  it('checks keys and parameters at compile time', () => {
    // @ts-expect-error — not a key of the catalogue
    expect(t('nav.nothing')).toBeUndefined();
    // @ts-expect-error — the message needs `message`
    expect(t('apiStatus.error')).toBe('API unavailable: {message}');
  });
});
