import { describe, expect, it } from 'vitest';
import { scoreT1V1, V1_UNITS } from '../../sims/t1V1';
import type { T1Measured } from '../../sims/t1Lib';
import { lightingSpread } from '../../sims/lightingLib';
import { calibratedLin, shippedModel } from '../../scripts/benchLib';
import { RECIPE } from '../../sims/t1Lib';

// raw readings that the frozen v1 prediction itself would give: raw = K + (v - Kbase) / (0.85 - Kbase) (W - K)
const K = [0.02, 0.021, 0.022];
const W = [0.4, 0.38, 0.36];
const KB = [0.0221, 0.0223, 0.0255];
function perfect(): T1Measured {
  const model = shippedModel();
  const samples: T1Measured['samples'] = {};
  for (const u of V1_UNITS) {
    const v = calibratedLin(
      model,
      {
        comps: RECIPE[u.shell].comps,
        ratios: RECIPE[u.shell].ratios,
        angle: 90,
      },
      4000,
    );
    samples[u.label] = {
      mean: v.map(
        (x, c) => K[c] + ((x - KB[c]) / (0.85 - KB[c])) * (W[c] - K[c]),
      ),
      se: [0, 0, 0],
    };
  }
  return { rows: { '0': { K, W }, '1': { K, W } }, samples };
}

describe('T1 frozen v1 scorer', () => {
  it('a photo that shows exactly the v1 prediction scores 0 dE00 on every cap unit', () => {
    const s = scoreT1V1(perfect());
    expect(s.units).toHaveLength(6);
    for (const u of s.units) expect(u.dE00).toBeLessThan(1e-6);
    expect(s.median).toBeLessThan(1e-6);
    expect(s.units.map((u) => u.recipe)).toEqual([
      'M',
      'C',
      'Y30W70',
      'M',
      'M',
      'M',
    ]);
  });
  it('shadow flags drop a unit, and a flagged reference pad drops its row', () => {
    const m = perfect();
    expect(scoreT1V1(m, { units: ['cap C'], rows: [] }).skipped).toEqual([
      'cap C',
    ]);
    const r = scoreT1V1(m, { units: [], rows: [1] });
    expect(r.skipped).toEqual(['swap M cap over C']);
    expect(r.units).toHaveLength(5);
  });
  it('a darker photo of one unit shows up as a dE00', () => {
    const m = perfect();
    m.samples['cap C'].mean = m.samples['cap C'].mean.map((x) => x * 0.7);
    const s = scoreT1V1(m);
    expect(s.units.find((u) => u.label === 'cap C')!.dE00).toBeGreaterThan(3);
  });
});

describe('lighting spread', () => {
  const v = (x: number) => [x, x, x];
  it('reports the dE00 of each photo against the per-unit median, skips units seen once', () => {
    const s = lightingSpread([
      { photo: 'a', note: 'x', values: { u: v(0.3), only: v(0.2) } },
      { photo: 'b', note: 'y', values: { u: v(0.3) } },
      { photo: 'c', note: 'z', values: { u: v(0.36) } },
    ]);
    expect(s.units.map((u) => u.unit)).toEqual(['u']);
    const u = s.units[0];
    expect(u.n).toBe(3);
    expect(u.perPhoto.find((p) => p.photo === 'a')!.dE00).toBeCloseTo(0, 9);
    expect(u.maxDE).toBeGreaterThan(1);
    expect(u.medianDE).toBeCloseTo(0, 9);
    expect(s.photos.find((p) => p.photo === 'c')!.maxDE).toBeCloseTo(
      u.maxDE,
      9,
    );
  });
});
