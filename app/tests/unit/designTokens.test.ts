import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  join(import.meta.dirname, '../../src/styles/tokens.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const block = (selector: string): Record<string, string> => {
  const at = css.indexOf(`${selector} {`);
  const body = css.slice(at, css.indexOf('\n}', at));
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [
      m[1],
      m[2]
        .replace(/\s+/g, ' ')
        .replace(/\( | \)/g, (p) => p.trim())
        .trim(),
    ]),
  );
};

type Rgb = [number, number, number];
/** resolves hex, var() and color-mix(in srgb, a p%, b), which is all the colour tokens use */
function colour(value: string, vars: Record<string, string>): Rgb {
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (ref) return colour(vars[ref[1]], vars);
  const mix = /^color-mix\(in srgb, (.+?) (\d+)%, (.+)\)$/.exec(value);
  if (mix) {
    const a = colour(mix[1], vars);
    const b = colour(mix[3], vars);
    const p = +mix[2] / 100;
    return a.map((v, i) => v * p + b[i] * (1 - p)) as Rgb;
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (!hex) throw new Error(`not a colour: ${value}`);
  return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as Rgb;
}

const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** WCAG 2.1 AA: 4.5 for text, 3 for control outlines and graphics */
const PAIRS: [fore: string, back: string, min: number][] = [
  ['--on-accent', '--accent', 4.5],
  ['--on-accent', '--accent-hover', 4.5],
  ['--accent', '--surface', 4.5],
  ['--accent', '--tint', 4.5],
  ['--accent-text', '--accent-soft', 4.5],
  ['--text', '--accent-soft', 4.5],
  ['--text', '--tint', 4.5],
  ['--text', '--viewer', 4.5],
  ['--text-2', '--bg', 4.5],
  ['--text-3', '--surface', 4.5],
  ['--text-3', '--tint', 4.5],
  ['--border-strong', '--surface', 3],
  ['--accent', '--bg', 3],
  ['--warn', '--surface', 4.5],
  ['--warn-ink', '--warn-soft', 4.5],
  ['--ok', '--ok-soft', 4.5],
  ['--danger', '--surface', 4.5],
];

describe('design tokens', () => {
  const light: Record<string, string> = block(':root');
  const dark: Record<string, string> = {
    ...light,
    ...block('[data-theme="dark"]'),
  };
  // the declared accent, and two others it may be swapped for in the one line
  const accents = [light['--accent-base'], '#0f7480', '#6a47d1'];

  it.each(accents)('text and outlines meet WCAG AA with accent %s', (base) => {
    for (const [name, theme] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      const vars: Record<string, string> = {
        ...theme,
        '--accent-base': base,
      };
      for (const [fore, back, min] of PAIRS) {
        const c = contrast(colour(vars[fore], vars), colour(vars[back], vars));
        expect(c, `${name} ${fore} on ${back}`).toBeGreaterThanOrEqual(min);
      }
    }
  });
});
