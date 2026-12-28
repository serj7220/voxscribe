import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { tRich } from './rich';

describe('tRich', () => {
  it('puts elements into the sentence where its parameters are', () => {
    const { container } = render(
      <p>
        {tRich('landing.legal', {
          privacy: <a href="/privacy">Privacy notice</a>,
          terms: <a href="/terms">Terms of use</a>,
        })}
      </p>,
    );

    expect(container.textContent).toBe('Details in the Privacy notice and the Terms of use.');
    expect(screen.getByRole('link', { name: 'Terms of use' }).getAttribute('href')).toBe('/terms');
  });

  it('takes plain values too', () => {
    const { container } = render(<p>{tRich('legal.updated', { date: '28 December 2026' })}</p>);

    expect(container.textContent).toBe('Last updated: 28 December 2026');
  });

  it('checks the parameters at compile time', () => {
    // @ts-expect-error — the message needs `privacy` and `terms`
    render(<p>{tRich('landing.legal', { privacy: 'x' })}</p>);
  });
});
