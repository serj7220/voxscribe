import axe from 'axe-core';

export interface AxeCheckOptions {
  /**
   * `false` for a page rendered on its own, without the site shell: axe's `region` rule would
   * flag all of it for being outside the header/main/footer landmarks the shell provides.
   */
  landmarks?: boolean;
}

/**
 * Runs axe-core on what is rendered and fails with one readable line per violation
 * (`rule: help — selectors`). Our own helper instead of `vitest-axe`/`jest-axe`: those are a thin
 * matcher around the same call, one stale and one built for Jest.
 *
 * `color-contrast` is off: jsdom has no layout or computed colours, so axe can't judge it
 * there — `theme/tokens.test.ts` checks the contrast of every token pair instead.
 */
export async function expectNoAxeViolations(
  context: Element,
  { landmarks = true }: AxeCheckOptions = {},
): Promise<void> {
  const results = await axe.run(context, {
    resultTypes: ['violations'],
    rules: {
      'color-contrast': { enabled: false },
      ...(!landmarks && { region: { enabled: false } }),
    },
  });
  const violations = results.violations.map(
    ({ id, help, nodes }) =>
      `${id}: ${help} — ${nodes.map(({ target }) => target.join(' ')).join(', ')}`,
  );
  if (violations.length > 0) {
    throw new Error(
      `axe found ${String(violations.length)} violation(s):\n${violations.join('\n')}`,
    );
  }
}
