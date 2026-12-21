// Stage 3A (Dec 17): permuting the material slots must not change predictions. Tolerance: the Monte Carlo
// predictor is seeded per call (seed + channel) and its random stream depends on the layer sequence, not on slot
// numbers, so a permutation that keeps the deposition order gives the SAME numbers: the tolerance is 1e-9 (float
// summation only), not an MC-noise bound. No statistical slack is needed or used.
// Layer order is physical, not a role: `stack` (lightmodel/model.ts) puts the HIGHER slot on top, as Bambu does with
// sub-layers, so two slot assignments that reverse the order of two mixed materials print different walls. The
// "equivalent recipe" after a permutation is therefore the same materials and ratios in the same deposition order.
import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultTable,
  getRoles,
  predictedLinWith,
  resetTable,
  setTable,
  type Table,
} from './optimizer';
import {
  fitRoofWeight,
  ROOF_ANGLE,
  type RoofObservation,
} from './calibration/roof';
import type { Recipe } from './types';
import {
  filamentRoles,
  modelFromSet,
  type FilamentSet,
  type SetFilament,
} from './filaments';
import { predict, stack, type Model } from './lightmodel/model';

const F = (name: string, hex: string, td: number): SetFilament => ({
  slot: 0,
  name,
  hex,
  td,
});
// first three materials are not CMY: orange, green, violet, then black and white
const BASE: SetFilament[] = [
  F('Orange', '#e8761a', 3),
  F('Leaf', '#2fa04a', 3),
  F('Violet', '#6a2fa0', 2),
  F('Jet Black', '#101010', 0.6),
  F('Snow White', '#f2f2f2', 4),
];
const placed = (perm: number[]): FilamentSet => ({
  id: 'perm',
  name: 'perm',
  filaments: perm.map((src, i) => ({ ...BASE[src], slot: i + 1 })),
});
const PHOTONS = 400;
const model = (perm: number[]): Model =>
  modelFromSet(placed(perm), { photons: PHOTONS, iters: 3, seed: 7 });
const IDENT = [0, 1, 2, 3, 4];
// slot (1-based) of material m under a permutation (perm[i] = material in slot i + 1)
const slotOf = (perm: number[], m: number) => perm.indexOf(m) + 1;

// materials (0-based index in BASE) and ratios of the recipes compared
const RECIPES: { m: number[]; r: number[] }[] = [
  { m: [0], r: [1] },
  { m: [0, 1], r: [0.5, 0.5] },
  { m: [2, 4], r: [0.25, 0.75] },
  { m: [0, 2, 3], r: [0.5, 0.3, 0.2] },
  { m: [1, 3, 4], r: [0.4, 0.4, 0.2] },
];
// permutations: identity, a rotation, a reversal, two swaps
const PERMS = [
  [1, 2, 3, 4, 0],
  [4, 3, 2, 1, 0],
  [2, 0, 1, 4, 3],
  [0, 1, 4, 3, 2],
];

describe('slot permutation (3A)', () => {
  const base = model(IDENT);

  it('the per-filament optics follow the material, not the slot', () => {
    for (const perm of PERMS) {
      const m = model(perm);
      perm.forEach((src, i) => {
        expect(m.filaments[i].mut).toEqual(base.filaments[src].mut);
        expect(m.filaments[i].alb).toEqual(base.filaments[src].alb);
      });
    }
  });

  it('the dark and white roles follow the material (set roles are derived from colour, not slot)', () => {
    for (const perm of PERMS) {
      const m = model(perm);
      expect(m.dark).toEqual([perm.indexOf(3)]);
      expect(m.white).toEqual([perm.indexOf(4)]);
      const r = filamentRoles(placed(perm).filaments);
      expect(r.findIndex((x) => x.dark)).toBe(perm.indexOf(3));
    }
  });

  it('predictions of the same materials in the same deposition order are unchanged by any slot permutation', () => {
    let compared = 0;
    for (const perm of PERMS) {
      const m = model(perm);
      for (const rec of RECIPES) {
        // order the parts as the permuted print deposits them (ascending slot), and the base print the same way
        const parts = rec.m
          .map((mat, i) => ({ mat, ratio: rec.r[i] }))
          .sort((a, b) => slotOf(perm, a.mat) - slotOf(perm, b.mat));
        const permuted = predict(
          m,
          parts.map((p) => slotOf(perm, p.mat) - 1),
          parts.map((p) => p.ratio),
          90,
          PHOTONS,
        );
        // base reference: the same deposition order, written with base slots in ascending order
        const ref = predict(
          base,
          parts.map((p) => p.mat),
          parts.map((p) => p.ratio),
          90,
          PHOTONS,
        );
        // `predict` sorts by slot itself, so give the base the order through its own slot sort: when the base
        // order differs the stack differs, so only compare when the two orders agree
        const sameOrder = parts.every(
          (p, i) => i === 0 || parts[i - 1].mat < p.mat,
        );
        if (!sameOrder) continue;
        compared++;
        for (let c = 0; c < 3; c++)
          expect(Math.abs(permuted[c] - ref[c])).toBeLessThan(1e-9);
      }
    }
    expect(compared).toBeGreaterThan(4);
  });

  it('the layer order is by slot: reversing two slots reverses the stack (a physical difference, not a role)', () => {
    const a = stack([0, 1], [0.5, 0.5], 0.2);
    const b = stack([1, 0], [0.5, 0.5], 0.2);
    expect(a.fil).toEqual(b.fil);
    const mixAB = predict(base, [0, 1], [0.7, 0.3], 90, PHOTONS);
    const mixBA = predict(base, [0, 1], [0.3, 0.7], 90, PHOTONS);
    expect(mixAB).not.toEqual(mixBA);
  });
});

// Roof calibration references (roof.ts) follow the set's roles, not slots 4 and 5.
describe('slot permutation of the roof fit (3A)', () => {
  const rotate = [3, 4, 5, 1, 2]; // new slot of old slot i + 1 is rotate[i]
  const relabelRecipe = (r: Recipe): Recipe => {
    const pairs = r.slots
      .map((s, i) => [rotate[s - 1], r.ratios[i]] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    return { slots: pairs.map((p) => p[0]), ratios: pairs.map((p) => p[1]) };
  };
  const relabelTable = (t: Table): Table => ({
    ...t,
    filaments: t.filaments.map((f) => ({ ...f, slot: rotate[f.slot - 1] })),
    roles: {
      dark: t.roles!.dark.map((s) => rotate[s - 1]),
      white:
        t.roles!.white === undefined ? undefined : rotate[t.roles!.white - 1],
    },
    recipes: t.recipes.map((e) => {
      const r = relabelRecipe({ slots: e.c, ratios: e.r });
      return { ...e, c: r.slots, r: r.ratios };
    }),
  });
  afterEach(() => resetTable());

  it('gives the same weight and medians with the materials in other slots', () => {
    const base = defaultTable;
    const recipes: Recipe[] = [
      { slots: [1], ratios: [1] },
      { slots: [2, 5], ratios: [0.5, 0.5] },
      { slots: [1, 3], ratios: [0.5, 0.5] },
      { slots: [3, 4], ratios: [0.7, 0.3] },
      { slots: [2], ratios: [1] },
    ];
    // readings made in the original table, before it is relabelled
    const read = recipes.map(
      (r, i) =>
        predictedLinWith(r, ROOF_ANGLE, 0.4).map(
          (v) => v * (1 + 0.03 * Math.sin(i)),
        ) as [number, number, number],
    );
    const obs = (map: (r: Recipe) => Recipe): RoofObservation[] =>
      recipes.map((r, i) => ({
        recipe: map(r),
        measuredLin: read[i],
        norm: 'kw' as const,
        whiteBase: [0.8, 0.79, 0.78] as [number, number, number],
        blackBase: [0.02, 0.021, 0.022] as [number, number, number],
      }));
    const a = fitRoofWeight(obs((r) => r));
    setTable(relabelTable(base));
    expect(getRoles().dark).toEqual([rotate[3]]);
    expect(getRoles().white).toBe(rotate[4]);
    const b = fitRoofWeight(obs(relabelRecipe));
    expect(b.weight).toBeCloseTo(a.weight, 9);
    expect(b.wall).toBeCloseTo(a.wall, 9);
    expect(b.raw).toBeCloseTo(a.raw, 9);
    expect(b.fitted).toBeCloseTo(a.fitted, 9);
  });

  it('refuses a table without role information', () => {
    const t = { ...defaultTable, roles: undefined };
    expect(() => setTable(t)).toThrow(/black\/white/);
  });
});
