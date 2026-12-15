// S0 of the model consolidation plan (consolidation-plan.md, section 6): the equivalence gate between the v2 engine
// running the v1 optics and the shipped v1 table. Measurement only; nothing here changes the app.
//
//   engine  = predictRecipe on {...v1ToV2(m), blackModel:'physical', black: NO_BLACK, deposit: 0}, the v1-equivalent call
//   v1      = the v1 forward kernel `predict` of lightmodel/model.ts (the kernel that baked recipes.json)
//   shipped = tests/fixtures/historical/recipes.json (one fixed draw, seed 7; its own noise is not known per entry)
//
// Variant (env): ANGLE=90|60|30|10. Optional: PHOTONS (default 4000, the bake's count), V1_BOOST (default 3, as
// verify/estimator.test.ts: v1 tallies only the cone), SEEDS (Welch seeds per recipe, default 6), LIMIT (recipes), STRIDE (every n-th recipe), both for smoke tests only.
//
// Per angle it reports
//   1. Welch t per recipe and channel, engine vs v1, SEEDS independent seeds each, on ALL 1905 recipes (v1 at V1_BOOST x
//      photons, engine at PHOTONS, the estimator.test rule). A recipe fails when its smallest channel p < ALPHA_CASE / 3
//      (Bonferroni over the channels). Fisher combination (verify/stats.ts fisherCombine) of the per-recipe p, taking for each
//      recipe the Bonferroni-adjusted minimum over channels, and of all recipe x channel p. Gate: Fisher p > ALPHA_COMBINED.
//   2. dE00 over the full table: engine vs shipped, v1 (fresh seed, PHOTONS) vs shipped, and the seed-to-seed noise
//      v1-v1 and engine-engine at the same photon count. Median and p90.
import { describe, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import modelJson from '../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import tableJson from '../tests/fixtures/historical/recipes.json' with { type: 'json' };
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import {
  modelFromJson,
  predict,
  type ModelJson,
} from '../src/lib/lightmodel/model';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model';
import { NO_BLACK } from '../src/lib/lightmodel/v2/materials';
import { predictRecipe } from '../src/lib/lightmodel/v2/predict';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import {
  ALPHA_CASE,
  ALPHA_COMBINED,
  compare,
  fisherCombine,
} from '../src/lib/lightmodel/verify/stats';

const ANGLE = Number(process.env.ANGLE ?? 90);
const PHOTONS = Number(process.env.PHOTONS ?? 4000);
const V1_BOOST = Number(process.env.V1_BOOST ?? 3);
const SEEDS = Number(process.env.SEEDS ?? 6);
const LIMIT = Number(process.env.LIMIT ?? 1e9);
/** Every STRIDE-th recipe (default 1 = all 1905); a local smoke run uses a stride, the gate itself must not. */
const STRIDE = Number(process.env.STRIDE ?? 1);
const OUT = process.env.SIM_OUT ?? 'sim-out';

const m1 = modelFromJson(modelJson as unknown as ModelJson);
const m2: ModelV2 = {
  ...v1ToV2(m1),
  blackModel: 'physical',
  black: NO_BLACK,
  deposit: 0,
};
interface Entry {
  c: number[];
  r: number[];
  lin: number[][];
}
const table = (tableJson as unknown as { recipes: Entry[] }).recipes
  .slice(0, LIMIT)
  .filter((_, i) => i % STRIDE === 0);
const angleIdx = (
  tableJson as unknown as { angles_deg: number[] }
).angles_deg.indexOf(ANGLE);

const lab = (v: ArrayLike<number>) =>
  linToLab([0, 1, 2].map((i) => Math.min(1, Math.max(1e-4, v[i]))) as RGB);
const dE = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  deltaE00(lab(a), lab(b));
const quant = (v: number[], q: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const median = (v: number[]) => quant(v, 0.5);
const stat = (v: number[]) => ({
  median: median(v),
  p90: quant(v, 0.9),
  mean: v.reduce((s, x) => s + x, 0) / v.length,
  n: v.length,
});

const v1 = (e: Entry, photons: number, seed: number) =>
  predict(
    m1,
    e.c.map((x) => x - 1),
    e.r,
    ANGLE,
    photons,
    seed,
  ) as number[];
const v2 = (e: Entry, photons: number, seed: number) =>
  [
    ...predictRecipe(
      m2,
      e.c.map((x) => x - 1),
      e.r,
      ANGLE,
      photons,
      seed,
    ),
  ] as number[];

describe(`engine equivalence gate, ${ANGLE} degrees`, () => {
  it('runs', () => {
    const t0 = Date.now();
    const recipes: unknown[] = [];
    const pRecipe: number[] = [];
    const pAll: number[] = [];
    const failures: string[] = [];
    const eShip: number[] = [];
    const vShip: number[] = [];
    const nV1: number[] = [];
    const nV2: number[] = [];
    const v1VsV2: number[] = [];
    // distinct seeds per role so the Welch samples are independent: v1 seeds 100.., engine seeds 5000..
    table.forEach((e, k) => {
      const a: number[][] = [];
      const b: number[][] = [];
      for (let s = 0; s < SEEDS; s++) {
        a.push(v1(e, V1_BOOST * PHOTONS, 100 + 13 * s));
        b.push(v2(e, PHOTONS, 5000 + 13 * s));
      }
      const ps = [0, 1, 2].map(
        (c) =>
          compare(
            a.map((x) => x[c]),
            b.map((x) => x[c]),
          ).p,
      );
      pAll.push(...ps);
      const pMin = Math.min(1, 3 * Math.min(...ps));
      pRecipe.push(pMin);
      if (pMin < ALPHA_CASE)
        failures.push(
          `${e.c.join('')}:${e.r.join('/')} p=${pMin.toExponential(2)}`,
        );
      // dE00 against the shipped entry, with the first seed of each (v1 at the bake's photon count)
      const ship = e.lin[angleIdx];
      const v1a = v1(e, PHOTONS, 1007);
      const v1b = v1(e, PHOTONS, 2007);
      const v2a = v2(e, PHOTONS, 1007);
      const v2b = v2(e, PHOTONS, 2007);
      eShip.push(dE(v2a, ship));
      vShip.push(dE(v1a, ship));
      nV1.push(dE(v1a, v1b));
      nV2.push(dE(v2a, v2b));
      v1VsV2.push(dE(v1a, v2a));
      // mean-vs-mean dE00 of the Welch samples: bias of the engine relative to v1, with the seed noise averaged down
      const mean = (xs: number[][]) =>
        [0, 1, 2].map((c) => xs.reduce((s, x) => s + x[c], 0) / xs.length);
      recipes.push({
        c: e.c,
        r: e.r,
        p: ps,
        pMin,
        dEmeans: dE(mean(a), mean(b)),
        dEship: eShip[k],
        dEv1ship: vShip[k],
      });
    });
    const out = {
      angle: ANGLE,
      photons: PHOTONS,
      v1Boost: V1_BOOST,
      seeds: SEEDS,
      recipes: table.length,
      welch: {
        alphaCase: ALPHA_CASE,
        alphaCombined: ALPHA_COMBINED,
        failCount: failures.length,
        failures: failures.slice(0, 60),
        fisherPerRecipe: fisherCombine(pRecipe),
        fisherAllChannels: fisherCombine(pAll),
        fisherPass: fisherCombine(pRecipe) > ALPHA_COMBINED,
        dEmeansEngineVsV1: stat(
          (recipes as { dEmeans: number }[]).map((r) => r.dEmeans),
        ),
      },
      dE00: {
        engineVsShipped: stat(eShip),
        v1NewSeedVsShipped: stat(vShip),
        v1VsV1Noise: stat(nV1),
        engineVsEngineNoise: stat(nV2),
        v1VsEngineSameSeed: stat(v1VsV2),
      },
      seconds: (Date.now() - t0) / 1000,
    };
    mkdirSync(OUT, { recursive: true });
    writeFileSync(
      join(OUT, `engine_gate_${ANGLE}.json`),
      JSON.stringify(out, null, 1),
    );
    writeFileSync(
      join(OUT, `engine_gate_${ANGLE}_recipes.json`),
      JSON.stringify(recipes),
    );
    console.log(JSON.stringify(out, null, 1));
  });
});
