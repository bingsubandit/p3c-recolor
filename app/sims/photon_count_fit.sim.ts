// M2 of project/research/gpu-acceleration.md: how the v2 fit's seed spread falls with the photon count.
// Variant: PHOTONS=4000|12000|40000 (one job each, see sims/README.md). Each job fits the SAME synthetic full
// plate v3 three times (SEEDS=3), changing only the kernel seeds of the fit, and reports the per-seed fit parameter
// spread and the held-out dE00 spread. Synthetic data only: no photo, no locked set is read, nothing is scored on
// data the fit saw (held-out recipes are not on the plate).
// Output: $SIM_OUT/photon_count_fit_<PHOTONS>.json and .txt.
//
// How the seeds vary without touching the fit: the fit's kernel seed of a prediction is fnv(JSON of recipe and
// geometry) + offset, and the kernel ignores unknown geometry keys, so an extra `seedTag` on every observation's
// geometry changes every seed and nothing else. The data (truth seed 5, 40 000-photon truth predictions, noise 0.004)
// is identical in all runs, so the spread is the fit's own Monte Carlo noise.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
import { bakeGeometry } from '../src/lib/lightmodel/v2/backing';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import { enumerateRecipes } from '../src/lib/lightmodel/model';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const PHOTONS = Number(process.env.PHOTONS ?? 4000);
const SEEDS = Number(process.env.SEEDS ?? 3);
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
const TRUTH_PHOTONS = Number(process.env.TRUTH_PHOTONS ?? 40000);
const HELD_PHOTONS = Number(process.env.HELD_PHOTONS ?? 40000);
const HELD_RECIPES = Number(process.env.HELD_RECIPES ?? 40);
const HELD_ANGLES: (number | 'top')[] = [90, 30, 'top'];
const WORKERS = Number(process.env.WORKERS ?? 4);

const q = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: number[]) => {
  if (v.length < 2) return 0;
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};
const lines: string[] = [];
const log = (s: string) => {
  lines.push(s);
  console.log(s);
};

it(`photon count ${PHOTONS}`, async () => {
  mkdirSync(OUT, { recursive: true });
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 5));
  const sim = simulateObs({ truth, photons: TRUTH_PHOTONS, noise: 0.004 });

  // held-out: recipes of the 5-filament 20-step grid that are not on the plate, at a wall, a roof and a top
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
  log(
    `PHOTONS=${PHOTONS} SEEDS=${SEEDS}: ${sim.obs.length} observations, ${held.length} held-out predictions (${pick.length} recipes off the plate x ${HELD_ANGLES.join('/')}), ${grid.length} off-plate grid recipes`,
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

  const runs: {
    seed: number;
    wallS: number;
    iterations?: number;
    cost?: number;
    mcFloor?: number;
    params: Record<string, number>;
    heldMedian: number;
    heldP90: number;
    heldMean: number;
    pred: RGB[];
  }[] = [];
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
      photons: PHOTONS,
    });
    const wallS = (performance.now() - t0) / 1000;
    const pred = predict(res.model);
    const de = pred.map((p, i) =>
      deltaE00(linToLab(p), linToLab(truthPred[i])),
    );
    runs.push({
      seed: s,
      wallS,
      iterations: res.iterations,
      cost: res.cost,
      mcFloor: res.mcFloor,
      params: res.params ?? {},
      heldMedian: q(de, 0.5),
      heldP90: q(de, 0.9),
      heldMean: mean(de),
      pred,
    });
    log(
      `seed ${s}: ${wallS.toFixed(0)} s, ${res.iterations} iterations, cost ${res.cost?.toFixed(1)}, held-out dE00 vs truth median ${runs[s].heldMedian.toFixed(2)} p90 ${runs[s].heldP90.toFixed(2)}`,
    );
  }

  // spread of the fit parameters between seeds: sd over seeds per key, summarised
  const keys = Object.keys(runs[0].params);
  const paramSd = keys.map((k) => {
    const v = runs.map((r) => r.params[k]);
    const m = mean(v);
    return {
      key: k,
      mean: m,
      sd: sd(v),
      relSd: Math.abs(m) > 1e-12 ? sd(v) / Math.abs(m) : 0,
    };
  });
  const rel = paramSd.map((p) => p.relSd);
  // near-zero terms (the sheen nuisance) have a large relative sd and a tiny absolute one: report both
  const isSheen = (k: string) => k.startsWith('sheen:');
  const absAll = paramSd.map((p) => p.sd);
  const absSheen = paramSd.filter((p) => isSheen(p.key)).map((p) => p.sd);
  const relOptical = paramSd.filter((p) => !isSheen(p.key)).map((p) => p.relSd);
  const stats = (v: number[]) => ({
    median: v.length ? q(v, 0.5) : 0,
    p90: v.length ? q(v, 0.9) : 0,
    max: v.length ? Math.max(...v) : 0,
    n: v.length,
  });
  // spread of the held-out predictions between seeds: dE00 between the fits' predictions, every pair of seeds
  const pair: number[] = [];
  for (let a = 0; a < SEEDS; a++)
    for (let b = a + 1; b < SEEDS; b++)
      runs[a].pred.forEach((p, i) =>
        pair.push(deltaE00(linToLab(p), linToLab(runs[b].pred[i]))),
      );
  const summary = {
    photons: PHOTONS,
    seeds: SEEDS,
    nObs: sim.obs.length,
    nHeldOut: held.length,
    heldOutVsTruthDE00: runs.map((r) => ({
      seed: r.seed,
      median: r.heldMedian,
      p90: r.heldP90,
      mean: r.heldMean,
    })),
    heldOutMedianSdBetweenSeeds: sd(runs.map((r) => r.heldMedian)),
    heldOutMedianRange: [
      Math.min(...runs.map((r) => r.heldMedian)),
      Math.max(...runs.map((r) => r.heldMedian)),
    ],
    seedToSeedPredictionDE00: {
      median: q(pair, 0.5),
      p90: q(pair, 0.9),
      max: Math.max(...pair),
    },
    paramRelSd: {
      median: q(rel, 0.5),
      p90: q(rel, 0.9),
      max: Math.max(...rel),
      n: rel.length,
    },
    paramAbsSd: stats(absAll),
    sheenAbsSd: stats(absSheen),
    paramRelSdExcludingSheen: stats(relOptical),
    params: paramSd,
    runs: runs.map(({ pred: _p, ...r }) => r),
  };
  log(
    `held-out dE00 vs truth: median per seed ${runs.map((r) => r.heldMedian.toFixed(2)).join(' / ')}; sd of the median between seeds ${summary.heldOutMedianSdBetweenSeeds.toFixed(3)}`,
  );
  log(
    `seed-to-seed dE00 between fitted held-out predictions: median ${summary.seedToSeedPredictionDE00.median.toFixed(2)}, p90 ${summary.seedToSeedPredictionDE00.p90.toFixed(2)}, max ${summary.seedToSeedPredictionDE00.max.toFixed(2)}`,
  );
  log(
    `fit parameters (${rel.length}): relative sd between seeds median ${summary.paramRelSd.median.toFixed(4)}, p90 ${summary.paramRelSd.p90.toFixed(4)}, max ${summary.paramRelSd.max.toFixed(4)}`,
  );
  log(
    `fit parameters, absolute sd between seeds: median ${summary.paramAbsSd.median.toExponential(2)}, p90 ${summary.paramAbsSd.p90.toExponential(2)}, max ${summary.paramAbsSd.max.toExponential(2)}; ${summary.sheenAbsSd.n} sheen terms (near zero): median ${summary.sheenAbsSd.median.toExponential(2)}, max ${summary.sheenAbsSd.max.toExponential(2)}; relative sd without sheen (${summary.paramRelSdExcludingSheen.n}): median ${summary.paramRelSdExcludingSheen.median.toFixed(4)}, p90 ${summary.paramRelSdExcludingSheen.p90.toFixed(4)}`,
  );
  writeFileSync(
    `${OUT}/photon_count_fit_${PHOTONS}.json`,
    JSON.stringify(summary, null, 1),
  );
  writeFileSync(
    `${OUT}/photon_count_fit_${PHOTONS}.txt`,
    `${lines.join('\n')}\n`,
  );
}, 21_600_000);
