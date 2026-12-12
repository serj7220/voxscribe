import { type DemoExample, DemoExampleSchema } from './schema';

/**
 * `examples/NN-<id>.json`, in file name order. Bundled with the demo pages only — a lazy chunk,
 * so the landing page and the app never download the texts.
 */
const files = import.meta.glob<unknown>('./examples/*.json', { eager: true, import: 'default' });

/** Validated as they load: a broken fixture fails loudly here (and in CI), not in a half-drawn page. */
export const DEMO_EXAMPLES: readonly DemoExample[] = Object.keys(files)
  .sort()
  .map((path) => DemoExampleSchema.parse(files[path]));

export function findDemoExample(id: string | undefined): DemoExample | undefined {
  return DEMO_EXAMPLES.find((example) => example.id === id);
}
