// The bad cases of rejected match rules (design section 3), on the real sheet. They chose the rule, so this is
// no test of how good it is: it only keeps those rules from coming back.
import { describe, expect, it } from 'vitest';
import { hexToLin, linToLab } from '../color';
import { quickOptics } from '../previewOptics';
import { sheetOfOptics } from '../sheetOf';
import type { SetFilament } from '../filaments';
import { seeOptions } from './seeMatch';

const set: SetFilament[] = [
  ['Cyan', '#0086D6'],
  ['Magenta', '#EC008C'],
  ['Yellow', '#F4EE2A'],
  ['Black', '#111111'],
  ['Clear', '#F4F4F4'],
].map(([name, hex], i) => ({
  slot: i + 1,
  name,
  hex,
  ...(name === 'Clear' ? { transparency: { kind: 'clear' as const } } : {}),
}));
const sheet = sheetOfOptics(quickOptics({ filaments: set }), set);

const closest = (hex: string, percent: number, mm: number) => {
  const lin = hexToLin(hex);
  const [best] = seeOptions(
    linToLab(lin),
    lin,
    { percent, mm, chord: 2 * mm },
    sheet,
    1,
  );
  const share = (slot: number) =>
    best.recipe.slots.reduce(
      (s, x, i) => s + (x === slot ? best.recipe.ratios[i] : 0),
      0,
    );
  return { ...best, share };
};

describe('the match on the cases that decided its rule', () => {
  it('does not darken yellow into an opaque brown to reach a percentage', () => {
    const m = closest('#F4EE2A', 80, 1.2);
    expect(m.share(4)).toBe(0);
    expect(m.share(3)).toBeGreaterThan(0);
  });

  it('adds no orange to a light blue to lower its contrast', () => {
    const m = closest('#A8D8F0', 80, 1.2);
    expect(m.share(2) + m.share(3)).toBeLessThan(m.share(1) + 1e-9);
  });

  it('keeps the blue at a low wish that clear cannot reach', () => {
    const m = closest('#4F8FD0', 10, 1.2);
    expect(m.share(1)).toBeGreaterThan(0);
  });

  it('does not print a light blue pane opaque', () => {
    const m = closest('#A8D8F0', 80, 1.2);
    expect(m.share(5)).toBeGreaterThan(0.5);
    expect(m.percent).toBeGreaterThan(40);
  });
});
