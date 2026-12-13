import { describe, expect, it } from 'vitest';
import { filamentShares, switchesPerLayer } from './printSummary';

describe('filamentShares', () => {
  it('weights each filament of a mix by area share and ratio, and sums to 1', () => {
    const r = filamentShares(
      {
        1: { slots: [1, 2], ratios: [0.5, 0.5] },
        2: { slots: [2], ratios: [1] },
      },
      { 1: 0.6, 2: 0.4 },
    );
    expect(r.map((x) => x.slot)).toEqual([1, 2]);
    expect(r[0].share).toBeCloseTo(0.3);
    expect(r[1].share).toBeCloseTo(0.7);
    expect(r.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1);
  });

  it('is empty without recipes or area', () => {
    expect(filamentShares({}, {})).toEqual([]);
    expect(
      filamentShares({ 1: { slots: [1], ratios: [1] } }, { 1: 0 }),
    ).toEqual([]);
  });

  it('ignores colours without a recipe yet', () => {
    const r = filamentShares(
      { 1: { slots: [3], ratios: [1] } },
      { 1: 0.5, 2: 0.5 },
    );
    expect(r).toEqual([{ slot: 3, share: 1 }]);
  });
});

/** A flat triangle at height z0..z1 (a vertical sliver) with the given extruder. */
const tri = (z0: number, z1: number) => [0, 0, z0, 1, 0, z0, 0, 0, z1];

describe('switchesPerLayer', () => {
  const recipes = {
    1: { slots: [1], ratios: [1] },
    2: { slots: [2, 3], ratios: [0.5, 0.5] },
    3: { slots: [1, 2], ratios: [0.5, 0.5] },
  };

  it('counts one change fewer than the filaments present in a layer', () => {
    // extruder 1 over 0..1 mm, extruder 2 over 0.4..1 mm; 0.2 mm layers
    const positions = new Float32Array([...tri(0, 1), ...tri(0.4, 1)]);
    const r = switchesPerLayer(positions, [1, 2], 1, recipes, 0.2);
    expect(r.perLayer.length).toBe(5);
    // layers 0 and 1: filament 1 only; layers 2..4: filaments 1, 2, 3
    expect([...r.perLayer]).toEqual([0, 0, 2, 2, 2]);
    expect(r.total).toBe(6);
    expect(r.max).toBe(2);
    expect(r.mean).toBeCloseTo(1.2);
  });

  it('state 0 uses the fallback extruder', () => {
    const positions = new Float32Array(tri(0, 0.4));
    const r = switchesPerLayer(positions, [0], 2, recipes, 0.2);
    expect([...r.perLayer]).toEqual([1, 1]);
  });

  it('a single filament needs no change; no triangles or a bad layer height give nothing', () => {
    const positions = new Float32Array(tri(0, 1));
    expect(switchesPerLayer(positions, [1], 1, recipes, 0.2).total).toBe(0);
    expect(
      switchesPerLayer(new Float32Array(0), [], 1, recipes, 0.2).perLayer,
    ).toHaveLength(0);
    expect(
      switchesPerLayer(positions, [1], 1, recipes, 0).perLayer,
    ).toHaveLength(0);
  });

  it('shares of one layer from two colours that overlap in height merge into one count', () => {
    const positions = new Float32Array([...tri(0, 0.2), ...tri(0, 0.2)]);
    const r = switchesPerLayer(positions, [2, 3], 1, recipes, 0.2);
    expect([...r.perLayer]).toEqual([2]);
  });
});
