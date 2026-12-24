// S3 v2 fits (pre-declaration: project/research/s3-prior-prereg-v2-2026-12-16.md). Reads only the Prusa FITTING set
// (sims/s3Data.ts). JOB=full START=mid|E1|E2 SEED=n: the joint fit on all 121 mixes. JOB=fold FOLDS="0,1": for each
// held-out material, the training fit without every mix of it, then the held-out fit of the material alone.
// SMOKE=1: plumbing check on palette 1 (numbers discarded). Writes s3v2_full_<start>_<seed>.json, s3v2_fold_<m>.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { labToLin, type Lab } from '../src/lib/color';
import {
  fitAll,
  type FitResult,
  type Observation,
} from '../src/lib/lightmodel/calibrate';
import { invertFilamentEngine } from '../src/lib/lightmodel/engineInvert';
import { cloneModel, type Model } from '../src/lib/lightmodel/model';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';
import { foldRows, loadS3Data, type Row } from './s3Data';
import { S3V2_CONFIG } from './s3v2Config';
import { fitOpts, lnMuOf, startModel, type StartKind } from './s3v2Lib';

const JOB = process.env.JOB ?? 'fold';
const SMOKE = process.env.SMOKE === '1';
const OUT = process.env.SIM_OUT ?? '/tmp/s3v2';
const START = (process.env.START ?? 'mid') as StartKind;
const SEED = Number(process.env.SEED ?? S3V2_CONFIG.seeds.fold);
const FOLDS = (process.env.FOLDS ?? '').split(',').filter(Boolean).map(Number);

const data = loadS3Data();
const mats = data.materials;
const inScope = (r: Row) => !SMOKE || r.palette === '1';
const free0 = mats
  .filter((m) => !SMOKE || m.palette === '1')
  .map((m) => m.index);

const obsOf = (rows: Row[]): Observation[] =>
  rows.map((r) => ({
    slots: r.materials,
    ratios: r.ratios,
    angle: 90,
    measuredLin: labToLin(r.lab as Lab),
  }));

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
    noise: L.noise,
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
  const r = fitAll(start, obsOf(rows), fitOpts(mats, seed, free, SMOKE));
  return { res: r, sum: summary(r, (Date.now() - t0) / 1000, rows) };
}

const provenance = () => ({
  commit: process.env.GITHUB_SHA ?? 'local',
  runId: process.env.GITHUB_RUN_ID ?? 'local',
  job: process.env.SIM_VARIANT ?? '',
  smoke: SMOKE,
  config: S3V2_CONFIG,
});

it('s3v2', () => {
  mkdirSync(OUT, { recursive: true });
  if (JOB === 'full') {
    const rows = [...data.solos, ...data.mixes].filter(inScope);
    const start = startModel(mats, START, SMOKE);
    const fit = {
      seed: SEED,
      start: START,
      ...runFit(start, rows, SEED, free0).sum,
    };
    writeFileSync(
      `${OUT}/s3v2_full_${START}_${SEED}.json`,
      JSON.stringify({
        ...provenance(),
        materials: mats,
        lnMu: {
          E1: mats.map((m) => lnMuOf(m).E1),
          E2: mats.map((m) => lnMuOf(m).E2),
        },
        nRows: rows.length,
        fit,
      }),
    );
    return;
  }
  const start = startModel(mats, 'mid', SMOKE);
  for (const m of FOLDS) {
    const { rows, free, orphans } = foldRows(data, m);
    const trainRows = rows.filter(inScope);
    const freeIn = free.filter((i) => free0.includes(i));
    if (SMOKE && !free0.includes(m)) continue;
    const seed = S3V2_CONFIG.seeds.fold;
    const train = runFit(start, trainRows, seed, freeIn);
    const m2 = cloneModel(train.res.model);
    m2.filaments[m] = {
      mut: [...start.filaments[m].mut],
      alb: [...start.filaments[m].alb],
    };
    for (const o of orphans) {
      m2.filaments[o].alb = invertFilamentEngine(
        m2,
        o,
        labToLin(data.solos[o].lab as Lab),
        {
          seed,
          iters: S3V2_CONFIG.fit.invertIters,
          mcTarget: BAKE_TARGET_DE00,
        },
      ).alb;
    }
    const heldRows = [
      data.solos[m],
      ...data.mixes.filter((r) => r.materials.includes(m)),
    ].filter(inScope);
    const held = runFit(m2, heldRows, seed, [m]);
    writeFileSync(
      `${OUT}/s3v2_fold_${m}.json`,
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
    console.log('fold', m, train.sum.seconds, held.sum.seconds);
  }
}, 21600000);
