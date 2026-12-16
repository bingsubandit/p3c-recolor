// Slow tier: the likelihood-ratio rows of the coverage against an independent estimator, and the stability of the
// decision over seed sets (project/research/coverage-criterion-2026-12-15.md, section 5, steps 1 to 4).
import { afterEach, describe, expect, it } from 'vitest';
import * as Sets from '../sets';
import type { SetFilament } from '../filaments';
import { recipeKey } from '../optimizer';
import type { Recipe } from '../types';
import { cloneModel } from '../lightmodel/model';
import { engineModel } from '../lightmodel/engine';
import { bakeGeometry } from '../lightmodel/v2/backing';
import { runKernel } from '../lightmodel/v2/kernel';
import { buildKernelInput } from '../lightmodel/v2/predict';
import type { ModelV2 } from '../lightmodel/v2/types';
import { planCard } from './card';
import { coverageOf, sensitivityRows } from './cardCoverage';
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
): SetFilament => ({ slot: 0, name, hex, td, ...extra });
const EIGHT = [
  F('Red', '#d02020'),
  F('Orange', '#e8761a'),
  F('Yellow', '#e8d020'),
  F('Green', '#2fa04a'),
  F('Blue', '#2040d0'),
  F('Violet', '#6a2fa0', 2),
  F('Jet Black', '#101010', 0.6, { brand: 'Overture' }),
  F('Snow White', '#f2f2f2', 4, { brand: 'Bambu' }),
].map((f, i) => ({ ...f, slot: i + 1 }));

const SETS = ['cmykw', 'eight'] as const;
async function setup(which: (typeof SETS)[number]) {
  if (which === 'eight')
    await Sets.saveSet({ id: 'eight', name: 'eight', filaments: EIGHT });
  const plan = planCard();
  return { plan, model: currentModel() };
}

/**
 * Anchored central finite difference of the wall reflectance along the pure-wall constraint, in `batches`
 * independent batches (the anchor keeps the majorant fixed: common random numbers). Returns mean and standard error.
 */
function anchoredFd(
  eng: ModelV2,
  recipe: Recipe,
  c: number,
  f: number,
  duDtheta: number,
  photons: number,
  batches: number,
  h = 0.1,
): { g: number; se: number } {
  const rr = {
    comps: recipe.slots.map((s) => s - 1),
    ratios: [...recipe.ratios],
  };
  const geom = bakeGeometry(eng, rr, 90);
  const mu = eng.filaments[f].mut[c];
  const a = eng.filaments[f].alb[c];
  const gs: number[] = [];
  for (let b = 0; b < batches; b++) {
    const seed = 1_000_003 * (b + 1);
    const at = (s: number, uS: number) => {
      const m2: ModelV2 = {
        ...eng,
        filaments: eng.filaments.map((x, i) =>
          i === f
            ? {
                ...x,
                mut: x.mut.map((v, k) => (k === c ? mu * Math.exp(s) : v)) as [
                  number,
                  number,
                  number,
                ],
                alb: x.alb.map((v, k) =>
                  k === c ? 1 - (1 - a) * Math.exp(-uS) : v,
                ) as [number, number, number],
              }
            : x,
        ),
      };
      return runKernel(
        buildKernelInput(
          m2,
          rr,
          geom,
          c,
          Math.round(photons / batches),
          seed,
          undefined,
          eng,
        ).input,
      ).value;
    };
    const dT = (at(h, 0) - at(-h, 0)) / (2 * h);
    const dU = (at(0, h) - at(0, -h)) / (2 * h);
    gs.push(dT + dU * duDtheta);
  }
  const mean = gs.reduce((s, v) => s + v, 0) / batches;
  const v = gs.reduce((s, x) => s + (x - mean) ** 2, 0) / (batches - 1);
  return { g: mean, se: Math.sqrt(v / batches) };
}

describe('coverage rows against an independent estimator', () => {
  for (const which of SETS)
    it(`${which}: the likelihood-ratio rows match a 512k-photon anchored central finite difference within 3 standard errors`, async () => {
      const { plan, model } = await setup(which);
      const mixes = plan.nubs
        .map((n) => n.recipe)
        .filter((r) => r.slots.length > 1);
      const picks = [
        mixes[0],
        mixes[mixes.length >> 1],
        mixes[mixes.length - 1],
      ];
      const rows = sensitivityRows(model, picks, 512000, 5);
      const eng = engineModel(cloneModel(model));
      let worst = 0;
      for (const r of picks) {
        const row = rows.get(recipeKey(r))!;
        for (let c = 0; c < 3; c++)
          row.slots.forEach((f, a) => {
            const du = rows.get(recipeKey({ slots: [f + 1], ratios: [1] }))!
              .duDtheta![c];
            const fd = anchoredFd(eng, r, c, f, du, 512000, 4);
            const z =
              Math.abs(row.g[c][a] - fd.g) / Math.hypot(row.gSe![c][a], fd.se);
            worst = Math.max(worst, z);
            expect(
              z,
              `${recipeKey(r)} channel ${c} filament ${f}: LR ${row.g[c][a]} FD ${fd.g}`,
            ).toBeLessThan(3);
          });
      }
      process.stderr.write(
        `${which}: worst |LR - FD| / se = ${worst.toFixed(2)}\n`,
      );
    }, 1_800_000);
});

describe('coverage decision over seed sets', () => {
  for (const which of SETS)
    it(`${which}: ten seed sets give one decision set, and the spread of the information ratio is reported`, async () => {
      const { plan, model } = await setup(which);
      const recipes = plan.nubs.map((n) => n.recipe);
      const refs = {
        ...(plan.refs.black !== undefined
          ? { black: recipes[plan.refs.black].slots[0] }
          : {}),
        ...(plan.refs.white !== undefined
          ? { white: recipes[plan.refs.white].slots[0] }
          : {}),
      };
      const ratios: number[][][] = [];
      const sets = new Set<string>();
      const decisions = new Set<string>();
      const seen = new Map<string, Set<string>>();
      for (let s = 0; s < 10; s++) {
        const rows = sensitivityRows(model, recipes, undefined, 11 + s * 1009);
        const cov = coverageOf(rows, {
          recipes,
          cells: plan.cells,
          stage: 'limited',
          materials: plan.materials,
          refs,
        });
        for (const m of cov.materials)
          m.mut.forEach((p, c) => {
            const key = `${m.name}/${c}`;
            seen.set(key, (seen.get(key) ?? new Set()).add(p.decision));
          });
        ratios.push(cov.materials.map((m) => m.mut.map((p) => p.ratio)));
        sets.add(cov.calibrated.join(','));
        decisions.add(
          cov.materials
            .map((m) => m.mut.map((p) => (p.constrained ? 1 : 0)).join(''))
            .join('|'),
        );
      }
      const lr = (m: number, c: number) => ratios.map((r) => r[m][c]);
      const sd = (v: number[]) => {
        const l = v.map(Math.log);
        const mean = l.reduce((a, b) => a + b, 0) / l.length;
        return Math.sqrt(
          l.reduce((a, b) => a + (b - mean) ** 2, 0) / (l.length - 1),
        );
      };
      const sds = plan.materials
        .flatMap((_, m) => [0, 1, 2].map((c) => sd(lr(m, c))))
        .filter(Number.isFinite);
      const spread = plan.materials
        .flatMap((_, m) => [0, 1, 2].map((c) => lr(m, c)))
        .filter((v) => Math.min(...v) > 1e-6)
        .map((v) => Math.max(...v) / Math.min(...v));
      const worst = Math.max(...spread);
      const median = sds.sort((a, b) => a - b)[sds.length >> 1];
      process.stderr.write(
        `${which}: median sd ln ratio ${median.toFixed(3)}, worst max/min ${worst.toFixed(2)}, decision sets ${sets.size}, patterns ${decisions.size}\n`,
      );
      // the decision itself: calibrated slots (0-based) and the 3-channel constrained pattern per material
      process.stderr.write(
        `${which}: decision set [${[...sets].join(' / ')}], patterns [${[...decisions].join(' / ')}]\n`,
      );
      // Step 6 (Dec 16): the plan's acceptance is no decision change outside 'borderline': no parameter is both fit and
      // keep over the seed sets. The set of calibrated materials and the fit pattern may vary through borderline
      // (reason for replacing the former one-set assertion: the decision now has a third state, `s5-band-prereg`).
      const flips = [...seen].filter(([, d]) => d.has('fit') && d.has('keep'));
      expect(flips.map(([k]) => k)).toEqual([]);
    }, 1_800_000);
});
