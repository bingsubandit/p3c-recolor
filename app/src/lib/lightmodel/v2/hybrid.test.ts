import { describe, expect, it } from 'vitest';
import { drawTruth, priorModel } from '../../../../tests/helpers/simObsV3';
import { bakeGeometry } from './backing';
import { adPredictGrad, naturalValue, routeOf } from './hybrid';
import { predictObs } from './predict';
import type { RecipeRef } from './types';

const model = drawTruth(priorModel(), 81);
const mix: RecipeRef = { comps: [0, 3], ratios: [0.9, 0.1] };
const solo: RecipeRef = { comps: [0], ratios: [1] };

describe('multi-fidelity routing and AD gradients', () => {
  it('routes exact 1D rows to ad and laminates, roofs and white cores elsewhere', () => {
    expect(routeOf(model, mix, bakeGeometry(model, mix, 'top'))).toBe('ad');
    expect(routeOf(model, solo, bakeGeometry(model, solo, 90))).toBe('ad');
    expect(routeOf(model, mix, bakeGeometry(model, mix, 90))).toBe('gap');
    expect(routeOf(model, solo, bakeGeometry(model, solo, 45))).toBe('gap');
    const skinW = {
      ...bakeGeometry(model, mix, 90),
      depth: 0.42,
      backing: {
        kind: 'solid' as const,
        material: 4,
        thickness: 7.58,
        then: { kind: 'escape' as const },
      },
    };
    expect(routeOf(model, mix, skinW)).toBe('tail');
    expect(routeOf(model, solo, skinW)).toBe('ad');
  });

  it('AD finite-difference gradients agree with the kernel score gradients (top mix)', () => {
    const g = bakeGeometry(model, mix, 'top');
    const ad = adPredictGrad(model, mix, g, { grad: true });
    const mc = predictObs(model, mix, g, {
      photons: 150000,
      seed: 3,
      grad: true,
    });
    for (let c = 0; c < 3; c++) {
      expect(Math.abs(ad.value[c] - mc.value[c])).toBeLessThan(
        4 * Math.sqrt(mc.variance![c]) + 1e-4,
      );
      for (const key of ['mut:0', 'alb:0', 'alb:3', 'ri', 'lambert']) {
        const a = ad.grad![c][key];
        const b = mc.grad![c][key];
        // the score gradients are noisier than the values: compare on the scale of the largest gradient
        const scale = Math.max(
          ...Object.values(ad.grad![c]).map((v) => Math.abs(v)),
          1e-3,
        );
        expect(Math.abs(a - b), `${key} ch${c}: ${a} vs ${b}`).toBeLessThan(
          0.08 * scale + 1e-3,
        );
      }
    }
  });

  it('natural values of the gradient keys', () => {
    const g = bakeGeometry(model, mix, 'top');
    expect(naturalValue(model, g, 'mut:0', 1)).toBe(model.filaments[0].mut[1]);
    expect(naturalValue(model, g, 'ri', 0)).toBe(model.ri);
    expect(naturalValue(model, g, 'lambert', 0)).toBe(0.9);
  });
});
