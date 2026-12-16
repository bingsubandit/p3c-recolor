import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import { engineChannel, engineModel, engineObs } from './engine';
import { invertFilamentEngine } from './engineInvert';
import type { Model } from './model';

const model = (): Model => ({
  filaments: [
    { mut: [3, 3, 3], alb: [0.9, 0.9, 0.9] },
    { mut: [20, 20, 20], alb: [0.9, 0.9, 0.9] },
  ],
  rback: 0.57,
  ri: 0.57,
  layer: 0.2,
  depth: 1.2,
});
const TARGET: RGB = [0.5, 0.3, 0.1];

describe('engine albedo inversion', () => {
  it('a solo wall at the inverted albedo reproduces its target on the same seed and photons', () => {
    const m = model();
    const r = invertFilamentEngine(m, 0, TARGET, { photons: 3000, seed: 7 });
    expect(r.photons).toBe(3000);
    const m2 = engineModel(m);
    m2.filaments[0].alb = r.alb;
    const o = engineObs(m2, [0], [1]);
    for (let c = 0; c < 3; c++)
      expect(engineChannel(m2, o, c, 3000, 7).value).toBeCloseTo(TARGET[c], 3);
  });
  it('is deterministic, and the planned photons depend on the filament only', () => {
    const a = invertFilamentEngine(model(), 1, TARGET, { seed: 7 });
    const b = invertFilamentEngine(model(), 1, TARGET, { seed: 7 });
    expect(b).toEqual(a);
    expect(a.photons).toBeGreaterThanOrEqual(1000);
    expect(a.photons).toBeLessThanOrEqual(200000);
  });
  it('plans more photons for a tighter target', () => {
    const loose = invertFilamentEngine(model(), 0, TARGET, {
      seed: 7,
      mcTarget: 4,
    });
    const tight = invertFilamentEngine(model(), 0, TARGET, {
      seed: 7,
      mcTarget: 1,
    });
    expect(tight.photons).toBeGreaterThan(loose.photons);
  });
});
