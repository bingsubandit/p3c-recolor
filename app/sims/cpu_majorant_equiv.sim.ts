// Branch claude/cpu-majorant: statistical equivalence and speed of the tighter Woodcock majorant (no 20/mm floor where
// no mirror exists) against the shipped rule (floor on every prediction). Every row (recipe, geometry) is predicted
// with gradients R times per rule at different seeds (value of the 3 channels, every gradient entry, deposit by finite
// differences); per quantity z = (mean_new - mean_old) / sqrt(s_new^2/R + s_old^2/R) from the replicas, and the chi-square of
// all z (expected: mean 1 per z, N degrees of freedom; the t statistic with R-1 df is used for p). Env: PHOTONS (20000), R (6),
// ROWS (V1|PLATE|BOTH), ONLY_ROW (a row name), OUT. Speed: kernel steps and wall time per rule, single thread, same photons.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { blackVWindows, planBlackV } from '../src/lib/calibration/blackV/plan';
import { uniqueKernels } from './blackVLib';
import { shippedV2 } from './plateALib';
import { majorantConfig, predictObs } from '../src/lib/lightmodel/v2/predict';
import type {
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';
import { chi2Sf } from '../tests/helpers/stats';

const env = process.env;
const PHOTONS = Number(env.PHOTONS ?? 20000);
const R = Number(env.R ?? 6);

interface Row {
  name: string;
  model: ModelV2;
  recipe: RecipeRef;
  geometry: ObsGeometry;
}

function rows(): Row[] {
  const out: Row[] = [];
  const which = env.ROWS ?? 'BOTH';
  if (which !== 'PLATE') {
    const plan = planBlackV();
    const m = shippedV2();
    for (const u of uniqueKernels(plan, blackVWindows(plan)))
      out.push({
        name: `V:${out.length}`,
        model: m,
        recipe: u.kernel.recipe,
        geometry: u.kernel.geometry,
      });
  }
  if (which !== 'V1') {
    const truth = anchorWhite(drawTruth(priorModel(), 7), 4, 6000);
    const sim = simulateObs({
      truth,
      units: [1, 0, 10, 3, 12, 2, 13, 14, 7],
      groups: [0, 1],
      photons: 500,
    });
    for (const o of sim.obs)
      out.push({
        name: `P:${o.id}`,
        model: truth,
        recipe: o.recipe,
        geometry: o.geometry,
      });
  }
  return out;
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const vari = (a: number[]) => {
  const m = mean(a);
  return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1);
};

function flat(
  m: ModelV2,
  r: RecipeRef,
  g: ObsGeometry,
  seed: number,
): { q: Record<string, number>; steps: number; ms: number } {
  const t0 = performance.now();
  const p = predictObs(m, r, g, {
    photons: PHOTONS,
    seed,
    grad: true,
    general: { deposit: 'shared' },
  });
  const ms = performance.now() - t0;
  const q: Record<string, number> = {};
  p.value.forEach((v, c) => (q[`v${c}`] = v));
  p.grad?.forEach((t, c) =>
    Object.entries(t).forEach(([k, v]) => (q[`${k}@${c}`] = v)),
  );
  return { q, steps: p.steps ?? 0, ms };
}

it('majorant equivalence and speed', () => {
  const only = env.ONLY_ROW;
  const rs = rows().filter((r) => !only || r.name === only);
  const res = { old: { steps: 0, ms: 0 }, neu: { steps: 0, ms: 0 } };
  const zs: {
    row: string;
    key: string;
    z: number;
    old: number;
    neu: number;
  }[] = [];
  let hasFloorChange = 0;
  for (const row of rs) {
    const runs: Record<'old' | 'neu', ReturnType<typeof flat>[]> = {
      old: [],
      neu: [],
    };
    for (let k = 0; k < R; k++)
      for (const mode of ['old', 'neu'] as const) {
        majorantConfig.floor =
          mode === 'old' ? 'always' : (env.RULE as never) || 'mirror';
        const seed = 1000 * k + 17 + (mode === 'old' ? 0 : 500);
        const f = flat(row.model, row.recipe, row.geometry, seed);
        runs[mode].push(f);
        res[mode].steps += f.steps;
        res[mode].ms += f.ms;
      }
    for (const key of Object.keys(runs.old[0].q)) {
      const a = runs.old.map((x) => x.q[key]);
      const b = runs.neu.map((x) => x.q[key]);
      const se = Math.sqrt(vari(a) / R + vari(b) / R);
      if (se > 0)
        zs.push({
          row: row.name,
          key,
          z: (mean(b) - mean(a)) / se,
          old: mean(a),
          neu: mean(b),
        });
      else if (mean(a) !== mean(b)) hasFloorChange++;
    }
  }
  const z2 = zs.reduce((s, x) => s + x.z * x.z, 0);
  const worst = [...zs]
    .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
    .slice(0, 8);
  const summary = {
    photons: PHOTONS,
    replicas: R,
    rows: rs.length,
    quantities: zs.length,
    meanZ: mean(zs.map((x) => x.z)),
    sdZ: Math.sqrt(vari(zs.map((x) => x.z))),
    meanZ2: z2 / zs.length,
    // z from R-replica means is Student t (R-1 df): var = (R-1)/(R-3); chi-square against that scale
    expectedMeanZ2: (2 * R - 2) / (2 * R - 4),
    fracAbsZgt3: zs.filter((x) => Math.abs(x.z) > 3).length / zs.length,
    worst,
    stepsOld: res.old.steps,
    stepsNew: res.neu.steps,
    stepRatio: res.neu.steps / res.old.steps,
    secondsOld: res.old.ms / 1000,
    secondsNew: res.neu.ms / 1000,
    speedup: res.old.ms / res.neu.ms,
    constantQuantitiesDiffering: hasFloorChange,
    // Welch t with 2(R-1) df has variance (2R-2)/(2R-4): chi-square of z / sd against N df (approximation; |z| tails of the
    // heavy-tailed gradient tallies are the thing to read: fracAbsZgt3 and the worst rows)
    chi2p: chi2Sf((z2 * (2 * R - 4)) / (2 * R - 2), zs.length),
  };
  console.log(JSON.stringify(summary, null, 1));
  const dir = env.OUT ?? 'scratch_tmp';
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(
      dir,
      `majorant_equiv_${PHOTONS}${only ? '_' + only.replace(/[^A-Za-z0-9]/g, '_') : ''}.json`,
    ),
    JSON.stringify({ summary, zs }),
  );
}, 21_600_000);
