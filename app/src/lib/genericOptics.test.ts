import { describe, expect, it } from 'vitest';
import { genericShared, PLA_INDEX } from './genericOptics';
import { internalDiffuseReflectance } from './internalReflectance';
import { PRESETS, modelFromSet } from './filaments';

describe('generic optics (0B-B)', () => {
  it('are derived: ri = rback = Fresnel r_i of PLA, layer 0.2, depth 3 x 0.4', () => {
    const g = genericShared();
    expect(PLA_INDEX).toBeCloseTo(1.459, 3);
    expect(g.ri).toBe(internalDiffuseReflectance(PLA_INDEX));
    expect(g.ri).toBeCloseTo(0.5706, 3);
    expect(g.rback).toBe(g.ri);
    expect(g.layer).toBe(0.2);
    expect(g.depth).toBeCloseTo(1.2, 12);
  });

  it('the shared terms of an estimate equal the generic defaults', () => {
    const set = PRESETS.find((p) => p.id === 'cmy')!;
    const m = modelFromSet(set, { photons: 200, iters: 2 });
    expect({
      rback: m.rback,
      ri: m.ri,
      layer: m.layer,
      depth: m.depth,
    }).toEqual(genericShared());
  });
});
