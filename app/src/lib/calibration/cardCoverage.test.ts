import { afterEach, describe, expect, it } from 'vitest';
import * as Sets from '../sets';
import { BUILTIN_SET, type SetFilament } from '../filaments';
import { recipeKey } from '../optimizer';
import type { Recipe } from '../types';
import { planCard } from './card';
import {
  coverageOf,
  MU_PRIOR_SD,
  planCoverage,
  type RecipeRow,
} from './cardCoverage';
import { currentModel } from './store';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

const F = (
  name: string,
  hex: string,
  td = 3,
  extra: Partial<SetFilament> = {},
): SetFilament => ({
  slot: 0,
  name,
  hex,
  td,
  ...extra,
});
const withSlots = (fs: SetFilament[]) =>
  fs.map((f, i) => ({ ...f, slot: i + 1 }));
const EIGHT = withSlots([
  F('Red', '#d02020'),
  F('Orange', '#e8761a'),
  F('Yellow', '#e8d020'),
  F('Green', '#2fa04a'),
  F('Blue', '#2040d0'),
  F('Violet', '#6a2fa0', 2),
  F('Jet Black', '#101010', 0.6, { brand: 'Overture' }),
  F('Snow White', '#f2f2f2', 4, { brand: 'Bambu' }),
]);

// ---- the threshold, on rows that are given (no Monte Carlo) -------------------------------------------------
/** a mixture's effective derivatives (dE00 per ln mu_t) per filament, the same in every channel */
const row = (slots: number[], g: number[]): RecipeRow => ({
  slots: slots.map((s) => s - 1),
  g: [0, 1, 2].map(() => [...g]),
  kappa: [1, 1, 1],
});
const pureRow = (s: number): RecipeRow => ({
  slots: [s - 1],
  g: [[0], [0], [0]],
  kappa: [1, 1, 1],
  duDtheta: [0, 0, 0],
});
const rec = (slots: number[], ratios: number[]): Recipe => ({ slots, ratios });
const rowsOf = (list: [Recipe, RecipeRow][]) =>
  new Map(list.map(([r, w]) => [recipeKey(r), w]));
const mats = [1, 2].map((s) => ({ slot: s, name: `M${s}` }));

describe('coverage threshold (data information at least the prior information)', () => {
  it('the break-even sensitivity: a filament is constrained exactly when its information reaches 1 / ln(2)^2, i.e. g >= sigma / ln 2', () => {
    // two mixtures, each sensitive to one filament only (effective derivative g dE00 per ln mu_t): the information
    // of filament f is g^2 / sigma^2, sigma = 1.3 dE00, against the prior's 1 / ln(2)^2
    const solos = [rec([1], [1]), rec([2], [1])];
    const mixA = rec([1, 2], [0.5, 0.5]);
    const mixB = rec([1, 2], [0.3, 0.7]);
    const at = (g: number) =>
      coverageOf(
        rowsOf([
          [solos[0], pureRow(1)],
          [solos[1], pureRow(2)],
          [mixA, row([1, 2], [g, 0])],
          [mixB, row([1, 2], [0, g])],
        ]),
        {
          recipes: [...solos, mixA, mixB],
          cells: 4,
          stage: 'limited',
          materials: mats,
          refs: {},
        },
      );
    const gStar = 1.3 / Math.LN2;
    expect(at(gStar * 0.97).materials[0].mut[0].constrained).toBe(false);
    expect(at(gStar * 1.03).materials[0].mut[0].constrained).toBe(true);
    for (const g of [0.5, 2, 5, 20]) {
      const p = at(g).materials[0].mut[0];
      expect(p.constrained).toBe(p.ratio >= 1);
      expect(p.dataInfo / (1 / MU_PRIOR_SD ** 2)).toBeCloseTo(p.ratio, 9);
      // at break-even the posterior sd is the prior sd over sqrt 2
      if (p.constrained)
        expect(p.sd).toBeLessThanOrEqual(MU_PRIOR_SD / Math.SQRT2 + 1e-9);
      else expect(p.sd).toBeGreaterThan(MU_PRIOR_SD / Math.SQRT2 - 1e-9);
    }
  });
  it('one mixture cannot separate its two filaments: neither is constrained however sensitive it is', () => {
    const solos = [rec([1], [1]), rec([2], [1])];
    const mix = rec([1, 2], [0.5, 0.5]);
    const c = coverageOf(
      rowsOf([
        [solos[0], pureRow(1)],
        [solos[1], pureRow(2)],
        [mix, row([1, 2], [50, 50])],
      ]),
      {
        recipes: [...solos, mix],
        cells: 3,
        stage: 'limited',
        materials: mats,
        refs: {},
      },
    );
    expect(c.materials.map((m) => m.mut[0].constrained)).toEqual([
      false,
      false,
    ]);
  });
  it('a filament with no mixture, or no pure observation, is not calibrated whatever the cell count', () => {
    const solo1 = rec([1], [1]);
    const only = coverageOf(rowsOf([[solo1, pureRow(1)]]), {
      recipes: [solo1],
      cells: 1,
      stage: 'accepted',
      materials: mats,
      refs: {},
    });
    expect(only.materials[0].state).toBe('estimated');
    expect(only.materials[0].mut.every((p) => p.ratio === 0)).toBe(true);
    // material 2 is only in a mixture (no pure observation): its extinction can be constrained but the albedo is
    // only the published colour, so it is not called calibrated
    const mix = rec([1, 2], [0.5, 0.5]);
    const c = coverageOf(
      rowsOf([
        [solo1, pureRow(1)],
        [rec([2], [1]), pureRow(2)],
        [mix, row([1, 2], [30, 0])],
        [rec([1, 2], [0.3, 0.7]), row([1, 2], [0, 30])],
      ]),
      {
        recipes: [solo1, mix, rec([1, 2], [0.3, 0.7])],
        cells: 2,
        stage: 'accepted',
        materials: mats,
        refs: {},
      },
    );
    expect(c.materials[1].albedo).toBe('prior');
    expect(c.materials[1].state).toBe('estimated');
    expect(c.materials[0].state).toBe('calibrated');
  });
});

// ---- the planner and the Monte Carlo sensitivity -------------------------------------------------------------
describe('coverage of the planned card', () => {
  it('eight materials with 16 cells: every material keeps a mixture (plain truncation left 7, 2, 2, 1, 1, 1, 1, 1)', async () => {
    await Sets.saveSet({ id: 'eight', name: 'eight', filaments: EIGHT });
    const plan = planCard();
    expect(plan.cells).toBe(16);
    expect(plan.candidates!.length).toBeGreaterThan(plan.cells);
    const count = new Array(9).fill(0);
    for (const n of plan.nubs.slice(0, plan.cells))
      if (n.recipe.slots.length > 1) for (const s of n.recipe.slots) count[s]++;
    expect(Math.min(...count.slice(1))).toBeGreaterThanOrEqual(1);
  });

  it('CMYKW: all five filaments are determined by the card, at every stage; rejected cells make a material estimated with a targeted request', async () => {
    const plan = planCard();
    // photo rejection: every cell with cyan except its solo is rejected
    const accepted = new Set(
      plan.nubs
        .filter(
          (n) => !(n.recipe.slots.includes(1) && n.recipe.slots.length > 1),
        )
        .map((n) => n.index),
    );
    const cov = planCoverage(currentModel(), plan, accepted, { seed: 11 });
    for (const st of ['filtered', 'limited'] as const) {
      expect(cov[st]!.materials.map((m) => m.state)).toEqual(
        new Array(5).fill('calibrated'),
      );
      expect(cov[st]!.calibrated).toEqual([0, 1, 2, 3, 4]);
    }
    const acc = cov.accepted!;
    expect(acc.materials[0].state).toBe('estimated');
    expect(acc.materials[0].mixtures).toBe(0);
    expect(acc.materials[0].reshoot).toMatch(
      /Cyan stays estimated: photograph the card again so that cells/,
    );
    // per material report: shared references and a sensitivity per parameter
    const k = acc.materials[1];
    expect(k.sharedRefs).toEqual({ black: true, white: true });
    expect(k.mut).toHaveLength(3);
    expect(k.mut.every((p) => p.sd > 0 && Number.isFinite(p.ratio))).toBe(true);
  }, 240000);

  it('eight filaments in one card of 16 cells: the report says which are not determined', async () => {
    await Sets.saveSet({ id: 'eight', name: 'eight', filaments: EIGHT });
    const plan = planCard();
    const cov = planCoverage(
      currentModel(),
      plan,
      new Set(plan.nubs.map((n) => n.index)),
      {
        seed: 11,
        stages: ['limited', 'accepted'],
      },
    );
    const byName = Object.fromEntries(
      cov.limited!.materials.map((m) => [m.name, m.state]),
    );
    expect(byName.Green).toBe('estimated');
    expect(byName.Blue).toBe('estimated');
    expect(byName['Jet Black']).toBe('calibrated');
    expect(cov.limited!.calibrated.length).toBeLessThan(8);
    // nothing was lost to rejection: the accepted stage equals the limited one
    expect(cov.accepted!.materials.map((m) => m.state)).toEqual(
      cov.limited!.materials.map((m) => m.state),
    );
  }, 240000);
});
void BUILTIN_SET;
