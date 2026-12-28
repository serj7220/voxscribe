import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { expectNoAxeViolations } from './axe';

describe('expectNoAxeViolations', () => {
  it('passes accessible markup', async () => {
    const { container } = render(
      <main>
        <h1>Title</h1>
        <button type="button">Save</button>
      </main>,
    );

    await expectNoAxeViolations(container);
  });

  it('fails with the rule and the element for each violation', async () => {
    const { container } = render(
      <main>
        <button type="button" />
        <input type="text" />
      </main>,
    );

    await expect(expectNoAxeViolations(container)).rejects.toThrow(/button-name: .* — button/);
    await expect(expectNoAxeViolations(container)).rejects.toThrow(/label: .* — input/);
  });

  it('ignores content outside landmarks only when asked to', async () => {
    const { container } = render(<p>Loose text</p>);

    await expect(expectNoAxeViolations(document.body)).rejects.toThrow(/region:/);
    await expectNoAxeViolations(container, { landmarks: false });
  });
});
