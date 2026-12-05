// E1 and E1b (VARIANT D | Dp) of project/research/fit-methods-literature.md (pre-registered there, "E1 pre-registration"): retrospective
// approximation. Env: VARIANT = A | B | C | Cp, TRUTH = 51..58 (one job per variant and truth). Synthetic only: full plate
// v3 of photon_count_fit.sim.ts, 3 fit seeds (seedTag 1000..1002), held-out = 120 off-plate predictions at 40 000
// photons with common seeds. Output $SIM_OUT/e1_<VARIANT>_<TRUTH>.json and .txt. Smoke test (the plate is fixed):
// SEEDS=1 STAGE_SCALE=0.05 TRUTH_PHOTONS=1000 HELD_PHOTONS=1000 HELD_RECIPES=4 (STAGE_SCALE scales every fit photon count).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
import {
  E1_STAGES,
  type FitV2Options,
} from '../src/lib/calibration/fitv2/types';
import { bakeGeometry } from '../src/lib/lightmodel/v2/backing';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import { enumerateRecipes } from '../src/lib/lightmodel/model';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const VARIANT = process.env.VARIANT ?? 'A';
const TRUTH = Number(process.env.TRUTH ?? 51);
const SEEDS = Number(process.env.SEEDS ?? 3);
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
const TRUTH_PHOTONS = Number(process.env.TRUTH_PHOTONS ?? 40000);
const HELD_PHOTONS = Number(process.env.HELD_PHOTONS ?? 40000);
const HELD_RECIPES = Number(process.env.HELD_RECIPES ?? 40);
const SCALE = Number(process.env.STAGE_SCALE ?? 1);
const HELD_ANGLES: (number | 'top')[] = [90, 30, 'top'];
const WORKERS = Number(process.env.WORKERS ?? 4);
const q = (v: number[], p: number) =>
  [...v].sort((a, b) => a - b)[
    Math.min(v.length - 1, Math.floor(p * v.length))
  ];

function variantOpts(): Partial<FitV2Options> {
  const sc = (n: number) => Math.round(n * SCALE);
  if (VARIANT === 'A') return { photons: sc(4000), maxIter: 12 };
  if (VARIANT === 'B') return { photons: sc(40000), maxIter: 12 };
  const stages = E1_STAGES.map((s) => ({ ...s, photons: sc(s.photons) }));
  if (VARIANT === 'D' || VARIANT === 'Dp') {
    // E1b: stage 3 at 20 000 photons
    const d = stages.map((s, i) =>
      i === 2 ? { ...s, photons: sc(20000) } : s,
    );
    return {
      staged: { stages: d, stageRejects: 2, weightMc: VARIANT === 'Dp' },
    };
  }
  if (VARIANT === 'C') return { staged: { stages, stageRejects: 2 } };
  if (VARIANT === 'Cp')
    return { staged: { stages, stageRejects: 2, weightMc: true } };
  throw new Error(`unknown VARIANT ${VARIANT}`);
}

it(`E1 ${VARIANT} truth ${TRUTH}`, async () => {
  mkdirSync(OUT, { recursive: true });
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, TRUTH));
  const sim = simulateObs({ truth, photons: TRUTH_PHOTONS, noise: 0.004 });
  const onPlate = new Set(
    sim.obs.map((o) => JSON.stringify([o.recipe.comps, o.recipe.ratios])),
  );
  const grid = enumerateRecipes(5, 20).filter(
    (r) => !onPlate.has(JSON.stringify([r.comps, r.ratios])),
  );
  const pick = grid
    .filter(
      (_, i) => i % Math.max(1, Math.floor(grid.length / HELD_RECIPES)) === 0,
    )
    .slice(0, HELD_RECIPES);
  const held = pick.flatMap((recipe) =>
    HELD_ANGLES.map((a) => ({
      recipe,
      geometry: bakeGeometry(truth, recipe, a),
    })),
  );
  const predict = (m: typeof truth) =>
    held.map(
      (h, i) =>
        predictObs(m, h.recipe, h.geometry, {
          photons: HELD_PHOTONS,
          seed: 900000 + i,
        }).value as RGB,
    );
  const truthPred = predict(truth);
  const runs = [];
  const lines: string[] = [];
  for (let s = 0; s < SEEDS; s++) {
    const obs = sim.obs.map((o) => ({
      ...o,
      geometry: { ...o.geometry, seedTag: 1000 + s } as typeof o.geometry,
    }));
    const t0 = performance.now();
    const res = await runFitV2(prior, obs, {
      blackModel: 'patch',
      workers: WORKERS,
      free: [0, 1, 2, 3, 4],
      ...variantOpts(),
    });
    const wallS = (performance.now() - t0) / 1000;
    const de = predict(res.model).map((p, i) =>
      deltaE00(linToLab(p), linToLab(truthPred[i])),
    );
    const run = {
      seed: s,
      wallS,
      iterations: res.iterations,
      cost: res.cost,
      fitPasses: res.fitWork?.passes,
      fitPhotonSteps: res.fitWork?.photonSteps,
      heldMedian: q(de, 0.5),
      heldP90: q(de, 0.9),
    };
    runs.push(run);
    const line = `${VARIANT} truth ${TRUTH} seed ${s}: ${wallS.toFixed(0)} s, ${run.iterations} iterations, ${run.fitPasses} passes, ${run.fitPhotonSteps} photon steps, cost ${run.cost?.toFixed(1)}, held-out median ${run.heldMedian.toFixed(3)} p90 ${run.heldP90.toFixed(3)}`;
    lines.push(line);
    console.log(line);
  }
  writeFileSync(
    `${OUT}/e1_${VARIANT}_${TRUTH}.json`,
    JSON.stringify({ variant: VARIANT, truth: TRUTH, runs }, null, 1),
  );
  writeFileSync(`${OUT}/e1_${VARIANT}_${TRUTH}.txt`, `${lines.join('\n')}\n`);
}, 21_600_000);
