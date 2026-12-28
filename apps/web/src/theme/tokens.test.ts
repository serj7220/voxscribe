import { describe, expect, it } from 'vitest';

import css from '../index.css?raw';

type Theme = 'light' | 'dark';

/** The `--vx-*` colours of one block of `index.css`, as oklch triples. */
function readTokens(theme: Theme): Map<string, [number, number, number]> {
  const selector = theme === 'light' ? ':root' : '.dark';
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf('\n}', start));
  const tokens = new Map<string, [number, number, number]>();
  for (const match of block.matchAll(
    /--vx-([\w-]+):\s*oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)/g,
  )) {
    const [, name = '', l = '', c = '', h = ''] = match;
    tokens.set(name, [Number(l) / 100, Number(c), Number(h)]);
  }
  return tokens;
}

/** WCAG relative luminance of an oklch colour (via OKLab → linear sRGB, clipped to the gamut). */
function luminance([lightness, chroma, hue]: [number, number, number]): number {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (value: number) => Math.min(1, Math.max(0, value));
  const red = clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const green = clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const blue = clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: number, second: number): number {
  const [light, dark] = first > second ? [first, second] : [second, first];
  return (light + 0.05) / (dark + 0.05);
}

/** Every foreground/background pair the components use. Text needs 4.5:1 (WCAG AA). */
const TEXT_PAIRS: readonly [foreground: string, backgrounds: readonly string[]][] = [
  ['fg', ['canvas', 'surface', 'subtle']],
  ['fg-muted', ['canvas', 'surface', 'subtle']],
  ['fg-subtle', ['canvas', 'surface']],
  ['accent-fg', ['canvas', 'surface', 'accent-subtle']],
  ['on-accent', ['accent', 'accent-hover']],
  ['danger-fg', ['canvas', 'surface', 'danger-subtle']],
  ['success-fg', ['canvas', 'surface', 'success-subtle']],
  ['warning-fg', ['warning-subtle']],
];

/** Non-text indicators need 3:1 against what is around them (WCAG 1.4.11). */
const UI_PAIRS: readonly [foreground: string, backgrounds: readonly string[]][] = [
  ['focus', ['canvas', 'surface']],
  // The edge of an input, a select, a mode card and the drop zone.
  ['border-input', ['canvas', 'surface']],
];

describe.each<Theme>(['light', 'dark'])('%s theme tokens', (theme) => {
  const tokens = readTokens(theme);

  const ratio = (foreground: string, background: string) => {
    const fg = tokens.get(foreground);
    const bg = tokens.get(background);
    if (!fg || !bg) {
      throw new Error(`Missing token --vx-${fg ? background : foreground} in the ${theme} theme`);
    }
    return contrast(luminance(fg), luminance(bg));
  };

  it('defines the same tokens as the light theme', () => {
    expect(tokens.size).toBeGreaterThan(0);
    expect([...tokens.keys()].sort()).toEqual([...readTokens('light').keys()].sort());
  });

  it.each(TEXT_PAIRS.flatMap(([fg, bgs]) => bgs.map((bg) => [fg, bg] as const)))(
    'text %s on %s meets 4.5:1',
    (fg, bg) => {
      expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(UI_PAIRS.flatMap(([fg, bgs]) => bgs.map((bg) => [fg, bg] as const)))(
    'indicator %s on %s meets 3:1',
    (fg, bg) => {
      expect(ratio(fg, bg)).toBeGreaterThanOrEqual(3);
    },
  );
});
