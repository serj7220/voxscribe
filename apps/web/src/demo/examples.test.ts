import { describe, expect, it } from 'vitest';

import { DEMO_EXAMPLES } from './examples';
import { DemoExampleSchema } from './schema';

/** The raw files, to name the broken one when a fixture doesn't match the schema. */
const files = import.meta.glob<unknown>('./examples/*.json', { eager: true, import: 'default' });

describe('demo examples', () => {
  it('has three or four examples', () => {
    expect(DEMO_EXAMPLES.length).toBeGreaterThanOrEqual(3);
    expect(DEMO_EXAMPLES.length).toBeLessThanOrEqual(4);
  });

  it.each(Object.entries(files))('%s matches the schema and its file name', (path, data) => {
    const result = DemoExampleSchema.safeParse(data);
    expect(result.error?.issues).toBeUndefined();
    expect(path).toBe(`./examples/${path.slice(11, 13)}-${result.data?.id ?? ''}.json`);
  });

  it('has unique ids', () => {
    const ids = DEMO_EXAMPLES.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('shows all three modes', () => {
    expect(new Set(DEMO_EXAMPLES.map(({ result }) => result.mode))).toEqual(
      new Set(['transcript', 'translation', 'summary']),
    );
  });

  it.each(DEMO_EXAMPLES.map((example) => [example.id, example] as const))(
    '%s has no Cyrillic text (the repository is public)',
    (_id, example) => {
      expect(JSON.stringify(example)).not.toMatch(/\p{Script=Cyrillic}/u);
    },
  );
});
