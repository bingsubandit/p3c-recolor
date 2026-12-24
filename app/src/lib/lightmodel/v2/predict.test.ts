import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../../color';
import { builtinModel } from '../../../../tests/fixtures/historical/ownerFit';
import { predict } from '../model';
import { runKernel } from './kernel';
import { cloneModelV2, v1ToV2 } from './model';
import { isOpaque } from './opacity';
import { buildKernelInput, predictObs, predictRecipe } from './predict';
import type { Backing, ModelV2, ObsGeometry, RecipeRef } from './types';

// MC tests for the v2 prediction API (WS4).

const de = (a: RGB, b: RGB) => deltaE00(linToLab(a), linToLab(b));

describe('v1 equivalence', () => {
  it('predictRecipe at 90 deg agrees with predict() on 20 random recipes within the MC floor', () => {
    const v1 = builtinModel();
    const m = v1ToV2(v1);
    let s = 12345;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const N = 4000;
    let cross = 0;
    let floor1 = 0;
    let floor2 = 0;
    const R = 20;
    for (let i = 0; i < R; i++) {
      const n = 1 + Math.floor(rnd() * 3);
      const comps = [0, 1, 2, 3, 4].sort(() => rnd() - 0.5).slice(0, n);
      const raw = comps.map(() => 0.1 + rnd());
      const tot = raw.reduce((a, x) => a + x, 0);
      const ratios = raw.map((x) => x / tot);
      const a = predict(v1, comps, ratios, 90, N, 101);
      const b = predict(v1, comps, ratios, 90, N, 202);
      const c = predictRecipe(m, comps, ratios, 90, N, 303);
      const d = predictRecipe(m, comps, ratios, 90, N, 404);
      cross += de(a, c) + de(b, d);
      floor1 += de(a, b);
      floor2 += de(c, d);
    }
    cross /= 2 * R;
    floor1 /= R;
    floor2 /= R;
    // different estimators: the cross difference sits on the noise of the two, not above it
    expect(cross).toBeLessThan(Math.max(floor1, floor2) * 1.5);
  });
});

// A small model with every majorant below the 60 /mm floor, so finite differences keep the same majorant.
const small = (): ModelV2 => ({
  family: 'v2',
  filaments: [
    { mut: [4, 6, 9], alb: [0.9, 0.85, 0.7], g: 0.1 },
    { mut: [12, 10, 8], alb: [0.5, 0.6, 0.7], g: 0.2 },
    { mut: [30, 28, 26], alb: [0.2, 0.25, 0.3], g: 0 },
    { mut: [20, 22, 25], alb: [0.95, 0.9, 0.85], g: 0.3 },
  ],
  ri: 0.6,
  interior: { kind: 'cavity' },
  layer: 0.2,
  depth: 1.2,
  blackModel: 'physical',
  black: { dK: 0.002, dC: 0.002, hW: 0.1, hC: 0.3 },
  dark: [2],
  white: [3],
});

const wall = (backing: Backing, depth = 1.2): ObsGeometry => ({
  mode: 'face',
  theta: 90,
  psi: 0,
  depth,
  layer: 0.2,
  backing,
});

describe('backing chain', () => {
  it('an infinitely clear far wall over escape equals the near wall over escape', () => {
    const m = small();
    // Ri 0: with Ri > 0 the back face of the near wall reflects in the cavity case (cavity faces carry Ri,
    // plan 2.2 / kernel) but not over a bare escape, so the two legitimately differ.
    m.ri = 0;
    m.filaments[1] = { mut: [1e-6, 1e-6, 1e-6], alb: [0.5, 0.5, 0.5] };
    const near: RecipeRef = { comps: [0], ratios: [1] };
    const clear: RecipeRef = { comps: [1], ratios: [1] };
    const opts = { photons: 40000, seed: 5 };
    const thin = predictObs(m, near, wall({ kind: 'escape' }, 0.6), opts).value;
    const cav = predictObs(
      m,
      near,
      wall(
        {
          kind: 'cavity',
          gap: 6,
          farWall: { recipe: clear, depth: 1.2 },
          then: { kind: 'escape' },
        },
        0.6,
      ),
      opts,
    ).value;
    for (let c = 0; c < 3; c++)
      expect(Math.abs(cav[c] - thin[c])).toBeLessThan(0.01);
  });

  it('an opaque recipe reads the same over a mirror and over a cavity (within 1 DE00)', () => {
    const m = small();
    m.interior = { kind: 'mirror', rback: 0.93 };
    const rec: RecipeRef = { comps: [3], ratios: [1] };
    expect(isOpaque(m, 3)).toBe(true);
    const opts = { photons: 20000, seed: 9 };
    const mirror = predictObs(m, rec, wall({ kind: 'mirror' }), opts).value;
    const cavity = predictObs(
      m,
      rec,
      wall({
        kind: 'cavity',
        gap: 8,
        farWall: { recipe: rec, depth: 1.2 },
        then: { kind: 'escape' },
      }),
      opts,
    ).value;
    expect(de(mirror, cavity)).toBeLessThan(1);
  });
});

describe('chain rule through virtual materials', () => {
  // Gradient of the 'face over cavity' value w.r.t. base mut / alb / g of a filament that is partly virtual
  // (dispersed K in the partner sub-layers), against central finite differences with common random numbers.
  const rec: RecipeRef = { comps: [1, 2], ratios: [0.6, 0.4] };
  const geom = wall({
    kind: 'cavity',
    gap: 3,
    farWall: { recipe: rec, depth: 1.2 },
    then: { kind: 'escape' },
  });
  const CH = 1;
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
  const value = (m: ModelV2, seed: number) =>
    runKernel(buildKernelInput(m, rec, geom, CH, 8000, seed).input).value;

  const cases: [string, 'mut' | 'alb' | 'g', number, number][] = [
    ['partner mut', 'mut', 1, 0.5],
    ['partner alb', 'alb', 1, 0.02],
    ['dark mut', 'mut', 2, 0.5],
    ['dark alb', 'alb', 2, 0.02],
    ['partner g', 'g', 1, 0.05],
  ];
  for (const [name, kind, f, h] of cases)
    it(`${name} matches CRN finite differences within 3 sigma`, () => {
      const m = small();
      const idx = kind === 'g' ? undefined : CH;
      const diffs: number[] = [];
      for (const seed of SEEDS) {
        const out = predictObs(m, rec, geom, {
          photons: 8000,
          seed,
          grad: true,
        });
        const analytic = out.grad![CH][`${kind}:${f}`];
        const bump = (d: number) => {
          const mm = cloneModelV2(m);
          if (kind === 'g') mm.filaments[f].g = (mm.filaments[f].g ?? 0) + d;
          else mm.filaments[f][kind][idx!] += d;
          return mm;
        };
        const fd = (value(bump(h), seed) - value(bump(-h), seed)) / (2 * h);
        diffs.push(analytic - fd);
      }
      const mean = diffs.reduce((a, x) => a + x, 0) / diffs.length;
      const sd = Math.sqrt(
        diffs.reduce((a, x) => a + (x - mean) ** 2, 0) / (diffs.length - 1),
      );
      expect(Math.abs(mean)).toBeLessThan(
        3 * (sd / Math.sqrt(diffs.length)) + 1e-4,
      );
    });

  it('dose and dispersal terms are finite-differenced and nonzero', () => {
    const m = small();
    const out = predictObs(m, rec, geom, {
      photons: 8000,
      seed: 3,
      grad: true,
    });
    for (const k of ['dK', 'dC', 'hW', 'hC'])
      expect(k in out.grad![CH]).toBe(true);
    // 2 materials, one dark: partners are not all white, so hC is live and hW is not
    expect(out.grad![CH].hC).not.toBe(0);
    expect(out.grad![CH].hW).toBe(0);
  });

  it('patch model returns no dose terms', () => {
    const m = small();
    m.blackModel = 'patch';
    delete m.black;
    const out = predictObs(m, rec, geom, {
      photons: 4000,
      seed: 3,
      grad: true,
    });
    expect('dK' in out.grad![CH]).toBe(false);
  });
});

describe('black model flag', () => {
  it("'patch' is the default of v1ToV2 and changes a dark mix; 'physical' with zero terms does not patch", () => {
    const m = v1ToV2(builtinModel());
    expect(m.blackModel).toBe('patch');
    const phys = cloneModelV2(m);
    phys.blackModel = 'physical';
    phys.black = { dK: 0, dC: 0, hW: 0, hC: 0 };
    const N = 8000;
    const withPatch = predictRecipe(m, [0, 3], [0.9, 0.1], 90, N, 3);
    const noPatch = predictRecipe(phys, [0, 3], [0.9, 0.1], 90, N, 3);
    expect(de(withPatch, noPatch)).toBeGreaterThan(3);
  });
});
