import { describe, expect, it } from 'vitest';
import fixture from '../../../../tests/fixtures/materials_v2_ref.json';
import type { RGB } from '../../color';
import { builtinModel } from '../../../../tests/fixtures/historical/ownerFit';
import { stack } from '../model';
import {
  composeMaterials,
  effectiveRatios,
  recipeMaterials,
} from './materials';
import { v1ToV2 } from './model';
import type { ModelV2 } from './types';

// Materials of a recipe (WS4). Reference numbers come from mdl.py::materials (tools/materials_ref.py).

const TK = { mut: [0.43, 0.39, 0.43] as RGB, alb: [0.59, 0.59, 0.59] as RGB };

describe('physical black model vs mdl.py::materials', () => {
  for (const c of fixture.cases) {
    it(`${c.name}`, () => {
      const m: ModelV2 = {
        family: 'v2',
        filaments: c.mut.map((mu, i) => ({
          mut: mu as RGB,
          alb: c.alb[i] as RGB,
          g: c.g[i],
        })),
        ri: c.ri,
        interior: { kind: 'cavity' },
        layer: fixture.layer,
        depth: 1.2,
        blackModel: 'physical',
        black: c.params,
        dark: [3],
        white: [4],
      };
      for (let ch = 0; ch < 3; ch++) {
        const ref = c.channels[ch];
        const got = recipeMaterials(
          m,
          { comps: c.comps, ratios: c.ratios },
          ch,
          fixture.layer,
        );
        expect([...got.stack.mat]).toEqual(ref.fil);
        got.stack.zend.forEach((z, i) => expect(z).toBeCloseTo(ref.zend[i], 9));
        expect(got.materials.mut.length).toBe(ref.mut.length);
        ref.mut.forEach((x, i) => {
          expect(got.materials.mut[i]).toBeCloseTo(x, 9);
          expect(got.materials.alb[i]).toBeCloseTo(ref.alb[i], 9);
          expect(got.materials.g[i]).toBeCloseTo(ref.g[i], 9);
        });
      }
    });
  }

  it('zero doses and zero dispersal give exactly the patch-off stack', () => {
    const m = v1ToV2(builtinModel());
    m.blackModel = 'physical';
    m.black = { dK: 0, dC: 0, hW: 0, hC: 0 };
    for (const [comps, ratios] of [
      [
        [3, 4],
        [0.3, 0.7],
      ],
      [
        [0, 3, 1],
        [0.5, 0.2, 0.3],
      ],
      [[2], [1]],
    ] as [number[], number[]][]) {
      const got = recipeMaterials(m, { comps, ratios }, 0, m.layer);
      const ref = stack(comps, ratios, m.layer);
      expect([...got.stack.mat]).toEqual(ref.fil);
      got.stack.zend.forEach((z, i) => expect(z).toBeCloseTo(ref.zend[i], 12));
      expect(got.materials.mut.length).toBe(m.filaments.length);
      expect(Object.keys(got.derived)).toHaveLength(0);
    }
  });

  it('dispersal keeps the layer thickness and mixes optics by volume fraction', () => {
    const m = v1ToV2(builtinModel());
    m.blackModel = 'physical';
    m.black = { dK: 0, dC: 0, hW: 0.1, hC: 0.3 };
    const got = composeMaterials(
      m,
      [{ comps: [3, 1], ratios: [0.4, 0.6] }],
      1,
      0.2,
    );
    expect(got.stacks[0].zend.at(-1)).toBeCloseTo(0.2, 12);
    const [v] = Object.keys(got.derived).map(Number);
    const w = got.derived[v];
    expect(w.reduce((a, x) => a + x.weight, 0)).toBeCloseTo(1, 12);
    // absorption and scattering coefficients of the virtual material are the weighted sums
    const mua = (i: number) =>
      m.filaments[i].mut[1] * (1 - m.filaments[i].alb[1]);
    const mus = (i: number) => m.filaments[i].mut[1] * m.filaments[i].alb[1];
    const T = got.materials;
    expect(T.mut[v] * (1 - T.alb[v])).toBeCloseTo(
      w.reduce((a, x) => a + x.weight * mua(x.base), 0),
      9,
    );
    expect(T.mut[v] * T.alb[v]).toBeCloseTo(
      w.reduce((a, x) => a + x.weight * mus(x.base), 0),
      9,
    );
  });
});

describe('patch black model', () => {
  const shipped = v1ToV2(builtinModel());
  it('applies effectiveRatios to an opaque dark filament', () => {
    const got = recipeMaterials(
      shipped,
      { comps: [0, 3], ratios: [0.9, 0.1] },
      0,
      shipped.layer,
    );
    // black 10 % -> boosted x3 -> 30 %
    expect(got.stack.zend[0]).toBeCloseTo(0.7 * shipped.layer, 9);
    expect([...got.stack.mat]).toEqual([0, 3]);
  });
  it('does not apply to a translucent black (opacity key)', () => {
    const m = v1ToV2(builtinModel());
    m.filaments[3] = { ...m.filaments[3], ...TK };
    const got = recipeMaterials(
      m,
      { comps: [0, 3], ratios: [0.9, 0.1] },
      0,
      m.layer,
    );
    expect(got.stack.zend[0]).toBeCloseTo(0.9 * m.layer, 9);
  });
  it('matches v1 stack() when the patch does not apply', () => {
    const got = recipeMaterials(
      shipped,
      { comps: [0, 1, 2], ratios: [0.2, 0.3, 0.5] },
      2,
      shipped.layer,
    );
    const ref = stack([0, 1, 2], [0.2, 0.3, 0.5], shipped.layer);
    expect([...got.stack.mat]).toEqual(ref.fil);
  });
});

describe('historical black patch (v2 blackModel patch only)', () => {
  it('boosts black in a coloured mix and leaves black-white alone', () => {
    expect(effectiveRatios([2, 3], [0.8, 0.2])[1]).toBeCloseTo(0.6);
    expect(effectiveRatios([3, 4], [0.2, 0.8])).toEqual([0.2, 0.8]);
    expect(effectiveRatios([2, 3], [0.98, 0.02])[1]).toBeCloseTo(0.15);
  });
});
