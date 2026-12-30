import { describe, expect, it } from 'vitest';
import { CHECKER_DARK_R, checkerDark } from './checker';
import { hexToLin, type RGB } from './color';
import { BACK_W } from './lightmodel/v2/opacity';
import { recipeSlabOptics } from './lightmodel/v2/slabTable';
import { genericShared } from './genericOptics';
import { seeRow, sheetPercent } from './onestep/seeMatch';
import { toDisplayLin } from './optimizer';
import { quickOptics } from './previewOptics';
import { solidSwatch } from './seeThroughSolid';
import { reachedPercent, sheetOfOptics } from './sheetOf';
import type { SetFilament } from './filaments';

const set: SetFilament[] = [
  { slot: 1, name: 'Cyan', hex: '#0086D6' },
  {
    slot: 2,
    name: 'Clear',
    hex: '#f4f4f4',
    transparency: { kind: 'clear' },
  },
];
const optics = quickOptics({ filaments: set });
const sheet = sheetOfOptics(optics, set);
const clamp = (v: RGB) => v.map((x) => Math.min(1, Math.max(0, x))) as RGB;

describe('the sheet of a mix', () => {
  const mix = { slots: [1, 2], ratios: [0.3, 0.7] };

  it('is the swatch before white and before black, and the percentage is their contrast', () => {
    const o = recipeSlabOptics(mix, optics, set, genericShared().ri);
    const pair = sheet(mix, 1.2, 2.4);
    expect(pair.white).toEqual(
      toDisplayLin(clamp(solidSwatch(o, 1.2, 2.4, BACK_W))),
    );
    expect(pair.black).toEqual(
      toDisplayLin(clamp(solidSwatch(o, 1.2, 2.4, 0))),
    );
    expect(reachedPercent(pair)).toBe(Math.round(sheetPercent(pair)));
    // the match reads the same number
    const lin = hexToLin('#88bbee');
    expect(seeRow([0, 0, 0], lin, 50, [pair]).percent[0]).toBe(
      sheetPercent(pair),
    );
  });

  it('over the dark tone follows from the pair, so the model side is drawn as the print side', () => {
    const dark = sheetOfOptics(optics, set, CHECKER_DARK_R)(mix, 1.2, 2.4);
    checkerDark(sheet(mix, 1.2, 2.4)).forEach((v, c) =>
      expect(v).toBeCloseTo(dark.white[c], 3),
    );
  });

  it('is more transparent with more clear and with less thickness', () => {
    const at = (clear: number, mm: number) =>
      sheetPercent(
        sheet({ slots: [1, 2], ratios: [1 - clear, clear] }, mm, 2 * mm),
      );
    expect(at(0.9, 1.2)).toBeGreaterThan(at(0.5, 1.2));
    expect(at(0.9, 0.6)).toBeGreaterThan(at(0.9, 4));
  });
});
