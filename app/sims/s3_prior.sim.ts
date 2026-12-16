// S3: the material-disjoint empirical-Bayes prior on ln mu_t. Pre-declaration:
// project/research/s3-prior-prereg-2026-12-16.md. Reads only the Prusa FITTING set (sims/s3Data.ts).
// JOB=full: the joint fit on all 121 mixes (3 seeds, estimate-start) and the start check (E1 start, one seed).
// JOB=fold FOLDS="0,1,2,3": for each held-out material m, the training fit without every mix of m, then the
// held-out fit of m alone with the others fixed. SMOKE=1: plumbing check on palette 1 only (numbers discarded).
// Writes SIM_OUT/s3_full.json or SIM_OUT/s3_fold_<m>.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { labToLin, type Lab } from '../src/lib/color';
import { modelFromSet, muPrior, type FilamentSet } from '../src/lib/filaments';
import {
  fitAll,
  type FitOptions,
  type FitResult,
  type Observation,
} from '../src/lib/lightmodel/calibrate';
import { invertFilamentEngine } from '../src/lib/lightmodel/engineInvert';
import { cloneModel, type Model } from '../src/lib/lightmodel/model';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';
import {
  foldRows,
  loadS3Data,
  S3_CONFIG,
  type Row,
  type S3Data,
} from './s3Data';

const JOB = process.env.JOB ?? 'fold';
const SMOKE = process.env.SMOKE === '1';
const OUT = process.env.SIM_OUT ?? '/tmp/s3';
const FOLDS = (process.env.FOLDS ?? '').split(',').filter(Boolean).map(Number);

const data: S3Data = loadS3Data();
const SMOKE_PALETTE = '1';
const inScope = (r: Row) => !SMOKE || r.palette === SMOKE_PALETTE;

const setOf = (withTd: boolean): FilamentSet => ({
  id: 'prusa-fitting',
  name: 'prusa-fitting',
  filaments: data.materials.map((m, i) => ({
    slot: i + 1,
    name: m.name,
    hex: m.hex,
    ...(withTd && m.td !== undefined ? { td: m.td } : {}),
  })),
});
const startModel = (withTd: boolean): Model =>
  modelFromSet(
    setOf(withTd),
    SMOKE ? { photons: 1500, kernel: 'v1' } : undefined,
  );

const obsOf = (rows: Row[]): Observation[] =>
  rows.map((r) => ({
    slots: r.materials,
    ratios: r.ratios,
    angle: 90,
    measuredLin: labToLin(r.lab as Lab),
  }));

const fitOpts = (seed: number, free: number[]): FitOptions => ({
  search: 'lm',
  lmRounds: SMOKE ? 2 : S3_CONFIG.fit.lmRounds,
  lmIters: SMOKE ? 2 : S3_CONFIG.fit.lmIters,
  invertIters: S3_CONFIG.fit.invertIters,
  ...(SMOKE ? { photons: 1500 } : {}),
  seed,
  free,
  laplace: true,
});

function summary(r: FitResult, seconds: number, rows: Row[]) {
  const L = r.laplace;
  if (!L) throw new Error('no laplace info');
  return {
    seconds,
    keys: L.keys,
    theta: L.theta,
    invDiag: L.invDiag,
    atBound: L.atBound,
    rss: L.rss,
    nu: L.nu,
    nEff: L.nEff,
    p: L.p,
    rounds: L.rounds,
    steps: r.steps,
    rowSq: L.rows.map((x) => ({
      palette: rows[x.obs].palette,
      pure: rows[x.obs].materials.length === 1,
      sq: x.sq,
    })),
  };
}

function runFit(start: Model, rows: Row[], seed: number, free: number[]) {
  const t0 = Date.now();
  const r = fitAll(start, obsOf(rows), fitOpts(seed, free));
  return { res: r, sum: summary(r, (Date.now() - t0) / 1000, rows) };
}

const provenance = () => ({
  commit: process.env.GITHUB_SHA ?? 'local',
  runId: process.env.GITHUB_RUN_ID ?? 'local',
  job: process.env.SIM_VARIANT ?? '',
  smoke: SMOKE,
  config: S3_CONFIG,
});

it('s3', () => {
  mkdirSync(OUT, { recursive: true });
  const free0 = data.materials
    .filter((m) => !SMOKE || m.palette === SMOKE_PALETTE)
    .map((m) => m.index);
  if (JOB === 'full') {
    const rows = [...data.solos, ...data.mixes].filter(inScope);
    const e2 = startModel(true);
    const e1 = startModel(false);
    const lnMu = {
      E2: data.materials.map((m) => Math.log(muPrior(m.hex, m.td))),
      E1: data.materials.map((m) => Math.log(muPrior(m.hex, undefined))),
    };
    const fits = (
      SMOKE ? [S3_CONFIG.seeds.full[0]] : [...S3_CONFIG.seeds.full]
    ).map((seed) => ({ seed, ...runFit(e2, rows, seed, free0).sum }));
    const startCheck = SMOKE
      ? undefined
      : {
          seed: S3_CONFIG.seeds.startCheck,
          ...runFit(e1, rows, S3_CONFIG.seeds.startCheck, free0).sum,
        };
    writeFileSync(
      `${OUT}/s3_full.json`,
      JSON.stringify({
        ...provenance(),
        materials: data.materials,
        lnMu,
        startMu: e2.filaments.map((f) => f.mut[0]),
        nRows: rows.length,
        fits,
        startCheck,
      }),
    );
    return;
  }
  const start = startModel(true);
  for (const m of FOLDS) {
    const { rows, free, orphans } = foldRows(data, m);
    const trainRows = rows.filter(inScope);
    const freeIn = free.filter((i) => free0.includes(i));
    if (SMOKE && !free0.includes(m)) continue;
    const seed = S3_CONFIG.seeds.fold;
    const train = runFit(start, trainRows, seed, freeIn);
    // held-out fit of m alone: the others stay at their training values; m starts at the estimate
    const m2 = cloneModel(train.res.model);
    m2.filaments[m] = {
      mut: [...start.filaments[m].mut],
      alb: [...start.filaments[m].alb],
    };
    for (const o of orphans) {
      // an orphan was not fitted: bring its albedo to its own solo cell at the estimate's mu_t
      const solo = data.solos[o];
      m2.filaments[o].alb = invertFilamentEngine(
        m2,
        o,
        labToLin(solo.lab as Lab),
        { seed, iters: S3_CONFIG.fit.invertIters, mcTarget: BAKE_TARGET_DE00 },
      ).alb;
    }
    const heldRows = [
      data.solos[m],
      ...data.mixes.filter((r) => r.materials.includes(m)),
    ].filter(inScope);
    const held = runFit(m2, heldRows, seed, [m]);
    writeFileSync(
      `${OUT}/s3_fold_${m}.json`,
      JSON.stringify({
        ...provenance(),
        heldOut: m,
        orphans,
        nTrainRows: trainRows.length,
        train: train.sum,
        trainFree: freeIn,
        held: held.sum,
        nHeldRows: heldRows.length,
      }),
    );
    console.log(
      'fold',
      m,
      'train',
      train.sum.seconds,
      's held',
      held.sum.seconds,
      's',
    );
  }
}, 21600000);
