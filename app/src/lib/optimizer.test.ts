import { describe, expect, it } from 'vitest';
import { linToHex } from './color';
import { optimizeAll, optimizeColor, predictedLin, table } from './optimizer';

describe('optimizer', () => {
  it('picks the entry whose color equals the target (penalty 0)', () => {
    const t = table.recipes.find((r) => r.c.length === 3 && !r.c.includes(4))!;
    const hex = linToHex(t.lin[0] as [number, number, number]);
    const res = optimizeColor(hex, { simplicityPenalty: 0 });
    expect(res.best.de).toBeLessThan(0.5);
    expect(res.best.previewHex).toBe(hex);
  });
  it('keeps black out of colored mixes by default, but allows grays', () => {
    const navy = optimizeColor('#1F2A55');
    for (const a of navy.alternatives) {
      const colored = a.recipe.slots.some((s) => s <= 3);
      expect(colored && a.recipe.slots.includes(4)).toBe(false);
    }
    const k = table.recipes.find((r) => r.c.length === 1 && r.c[0] === 4)!;
    expect(
      optimizeColor(linToHex(k.lin[0] as [number, number, number])).best.recipe
        .slots,
    ).toEqual([4]);
  });
  it('maxBlack limits black in colored mixes when enabled', () => {
    const res = optimizeColor('#1F2A55', {
      blackInColors: true,
      maxBlack: 0.05,
    });
    for (const a of res.alternatives) {
      const i = a.recipe.slots.indexOf(4);
      const colored = a.recipe.slots.some((s) => s <= 3);
      expect(i < 0 || !colored || a.recipe.ratios[i] <= 0.05 + 1e-9).toBe(true);
    }
  });
  it('interpolates and clamps angles', () => {
    const r = { slots: [3], ratios: [1] };
    expect(predictedLin(r, 120)).toEqual(predictedLin(r, 90));
    expect(predictedLin(r, 0)).toEqual(predictedLin(r, 10));
    const mid = predictedLin(r, 75);
    expect(mid[0]).toBeGreaterThan(
      Math.min(predictedLin(r, 90)[0], predictedLin(r, 60)[0]) - 1e-9,
    );
  });
  it('flags out of reach and returns 12 alternatives', () => {
    const [a] = optimizeAll([{ sourceExtruder: 1, hex: '#00FF00' }]);
    expect(a.de).toBeGreaterThan(0);
    expect(optimizeColor('#808080').alternatives.length).toBe(12);
  });
});
