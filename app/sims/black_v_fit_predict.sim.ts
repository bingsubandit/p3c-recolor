// Print V, step 2 of the plan (5.0, 5.3): fit on the V1 windows, write predictions for the V2 windows. RUN ONLY AFTER
// the V1 windows are measured (and the V2 windows are NOT looked at): the output is committed before V2 is measured.
//
// Input  MEASURED=<json>: {"raw": true, "readings": {"<window id>": [r, g, b], ...}} linear RAW readings of the V1
//        windows and of the reference windows of piece V1 (pins F:pinLow|pinMid:<k>, bare halves T:bareK|bareW:<u>) as
//        windows.json defines them. The V2 windows are not needed and are never read.
//        SYNTH=1 instead: truth = the shipped model with deposit and rLoop set (SYNTH_D, SYNTH_RLOOP), synthetic
//        readings for V1 only (pipeline self-test; says nothing about the physics).
// Env    VARIANTS (default P0r,G0,G1,G2), PHOTONS_FIT (default 4000, the app's fit default), PHOTONS_FINAL (default
//        400000), OUT, APP_COMMIT, WRITTEN.
// Variants (plan 5.3), every one fitted on V1 only through fitV2Sync (raw photos, cavity interior, K frozen: free = C, Y, W):
//   P0r  patch on, no deposit, no R: the comparator of plan 5.4
//   G0   patch off (dark role cleared), no deposit, no R
//   G1   G0 + shared deposit d (FitV2Options.general.deposit 'shared'; model field `deposit`, key 'deposit')
//   G2   G1 + rLoop (general.rLoop; key 'rLoop'; rLayer stays 0 in V: one layer height, plan 5.2)
// Selection of the general model (pre-registered, V1 only, no cross-validation): G2 replaces G1 only if the fitted rLoop
// exceeds twice its posterior sd AND the V1 median dE00 falls by at least 0.3 (the photon noise floor of plan 5.3);
// otherwise G1. The chosen one is the "general model" of plan 5.4; P0r is always written beside it. If G1's deposit is
// within twice its posterior sd of 0, say so in the report (the fit then does not need a deposit).
// Run: npx vitest run -c sims/vitest.sims.config.ts sims/black_v_fit_predict.sim.ts --silent=false
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import type { RGB } from '../src/lib/color';
import { fitV2Sync } from '../src/lib/calibration/fitv2/run';
import type { FitV2Result } from '../src/lib/calibration/fitv2/types';
import { PLATE_LAYER, SIGMA } from '../src/lib/calibration/v3/observations';
import type {
  ObservationV2,
  FeatureKind,
} from '../src/lib/calibration/v3/types';
import {
  blackVWindows,
  planBlackV,
  type BlackVPlan,
  type VWindow,
} from '../src/lib/calibration/blackV/plan';
import { windowKernel } from '../src/lib/calibration/blackV/predict';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import { PHOTON_SEEDS, predictUnique, shippedV2, summary } from './plateALib';
import { predictWindows } from './blackVLib';

const env = process.env;
const PHOTONS_FIT = Number(env.PHOTONS_FIT ?? 4000);
const PHOTONS_FINAL = Number(env.PHOTONS_FINAL ?? 400000);
const VARIANTS = (env.VARIANTS ?? 'P0r,G0,G1,G2').split(',');
const SELECT_MARGIN = 0.3;

type Readings = Record<string, RGB>;

/** Synthetic V1 readings: the truth model's q on the model footing mapped onto a made-up camera (raw K 0.02, W 0.8). */
function synthReadings(plan: BlackVPlan, truth: ModelV2): Readings {
  const ws = blackVWindows(plan).filter((w) => w.piece === 0);
  const kern = (w: VWindow) => windowKernel(plan, w);
  const { map } = predictUnique(
    truth,
    ws.map(kern) as never,
    PHOTONS_FINAL > 100000 ? 100000 : PHOTONS_FINAL,
  );
  const val = (w: VWindow) =>
    map.get(JSON.stringify([kern(w).recipe, kern(w).geometry]))!.value;
  const out: Readings = {};
  const rk: RGB = [0.02, 0.02, 0.02],
    rw: RGB = [0.8, 0.8, 0.8];
  for (const w of ws) {
    if (w.refs) {
      const K = val(ws.find((x) => x.id === w.refs!.k)!),
        W = val(ws.find((x) => x.id === w.refs!.w)!),
        S = val(w);
      out[w.id] = [0, 1, 2].map(
        (c) => rk[c] + ((S[c] - K[c]) / (W[c] - K[c])) * (rw[c] - rk[c]),
      ) as RGB;
    } else out[w.id] = w.backing === 'K' ? rk : rw;
  }
  return out;
}

function loadReadings(plan: BlackVPlan): Readings {
  if (env.SYNTH === '1') {
    const truth = {
      ...shippedV2(),
      deposit: Number(env.SYNTH_D ?? 0.006),
      rLoop: Number(env.SYNTH_RLOOP ?? 0.1),
    };
    return synthReadings(plan, truth);
  }
  const j = JSON.parse(readFileSync(env.MEASURED!, 'utf8')) as {
    raw: boolean;
    readings: Record<string, number[]>;
  };
  if (!j.raw) console.warn('measured file is not RAW: say so in the ledger');
  return Object.fromEntries(
    Object.entries(j.readings).map(([k, v]) => [k, v as RGB]),
  );
}

/** V1 observations (piece 0 only: V2 is never touched). */
function v1Observations(plan: BlackVPlan, rd: Readings): ObservationV2[] {
  const ws = blackVWindows(plan).filter((w) => w.piece === 0);
  const byId = new Map(ws.map((w) => [w.id, w]));
  const obs: ObservationV2[] = [];
  for (const w of ws) {
    if (w.feature !== 'skin' && w.feature !== 'tile') continue;
    const kw = byId.get(w.refs!.k)!,
      ww = byId.get(w.refs!.w)!;
    const raw = rd[w.id];
    if (!raw || !rd[kw.id] || !rd[ww.id]) continue;
    const k = windowKernel(plan, w);
    const kk = windowKernel(plan, kw),
      wk = windowKernel(plan, ww);
    const face = w.feature === 'skin';
    obs.push({
      id: w.id,
      unit: w.unit,
      piece: w.piece,
      feature: (face
        ? w.backing === 'K'
          ? 'skinK'
          : 'skinW'
        : w.backing === 'K'
          ? 'wedgeK'
          : 'wedgeW') as FeatureKind,
      photo: w.photo,
      recipe: k.recipe,
      geometry: k.geometry,
      raw,
      ref: {
        k: { raw: rd[kw.id], geometry: kk.geometry, recipe: kk.recipe },
        w: { raw: rd[ww.id], geometry: wk.geometry, recipe: wk.recipe },
      },
      orient: face ? 'wall' : 'top',
      sigma: face ? SIGMA.face : SIGMA.top,
      warnings: [],
    });
  }
  return obs;
}

const GENERAL: Record<
  string,
  { deposit?: 'shared'; rLoop?: boolean } | undefined
> = {
  P0r: undefined,
  G0: undefined,
  G1: { deposit: 'shared' },
  G2: { deposit: 'shared', rLoop: true },
};

/** One variant: fit on V1 (C, Y, W optics free, K frozen; general terms as the variant says). */
function fitVariant(obs: ObservationV2[], v: string): FitV2Result {
  const m0: ModelV2 = v === 'P0r' ? shippedV2() : { ...shippedV2(), dark: [] };
  console.log(`fit ${v} at ${PHOTONS_FIT} photons`);
  const r = fitV2Sync(m0, obs, {
    blackModel: 'patch',
    free: [0, 2, 4],
    interior: 'cavity',
    raw: { F: true, T: true },
    photons: PHOTONS_FIT,
    ...(GENERAL[v] ? { general: GENERAL[v] } : {}),
  });
  // the refit model keeps the cleared dark role of the no-patch variants
  return v === 'P0r' ? r : { ...r, model: { ...r.model, dark: [] } };
}

const med = (r: FitV2Result) =>
  summary(r.residuals.filter((x) => x.id.includes(':')).map((x) => x.dE00));

it('fit on V1, predict V2', () => {
  const plan = planBlackV();
  const rd = loadReadings(plan);
  const obs = v1Observations(plan, rd);
  if (!obs.length)
    throw new Error('no V1 observations: check the MEASURED ids');
  const fits: Record<string, FitV2Result> = {};
  for (const v of VARIANTS) fits[v] = fitVariant(obs, v);
  const sd = (v: string, k: string) => fits[v]?.posteriorSd?.[k];
  const par = (v: string, k: string) => fits[v]?.params?.[k];
  const g2Better =
    fits.G2 !== undefined &&
    fits.G1 !== undefined &&
    (par('G2', 'rLoop') ?? 0) > 2 * (sd('G2', 'rLoop') ?? Infinity) &&
    med(fits.G1).median - med(fits.G2).median >= SELECT_MARGIN;
  const general = g2Better
    ? 'G2'
    : VARIANTS.includes('G1')
      ? 'G1'
      : (VARIANTS.find((x) => x !== 'P0r') ?? 'P0r');
  const sh = (c: string) => execSync(c).toString().trim();
  const dir = env.OUT ?? 'scratch_tmp';
  mkdirSync(dir, { recursive: true });
  // predictions for every V2 window per variant (V2 windows are only predicted here, never read from the photos)
  const v2 = blackVWindows(plan).filter((w) => w.piece === 1);
  const summ: Record<string, unknown> = {};
  for (const v of VARIANTS) {
    const f = fits[v];
    const { rows, refs } = predictWindows(f.model, plan, PHOTONS_FINAL, {
      windows: v2,
    });
    const r = {
      meta: {
        variant: v,
        selectedGeneral: general,
        written: env.WRITTEN ?? new Date().toISOString().slice(0, 10),
        statement:
          'Fitted on the V1 windows only; written before any V2 window is measured.',
        appCommit: env.APP_COMMIT ?? sh('git rev-parse HEAD'),
        photonsFit: PHOTONS_FIT,
        photonsFinal: PHOTONS_FINAL,
        seeds: PHOTON_SEEDS,
        layer: PLATE_LAYER,
        synthetic: env.SYNTH === '1',
        deposit: f.model.deposit ?? 0,
        rLoop: f.model.rLoop ?? 0,
        rLayer: 0,
        posteriorSd: f.posteriorSd,
        v1Median: med(f).median,
        v1P90: med(f).p90,
        converged: f.converged,
        warnings: f.warnings,
        filaments: f.model.filaments,
      },
      observations: rows,
      references: refs,
    };
    writeFileSync(
      join(dir, `predictions-${v}.json`),
      JSON.stringify(r, null, 1),
    );
    summ[v] = {
      deposit: r.meta.deposit,
      rLoop: r.meta.rLoop,
      v1Median: r.meta.v1Median,
    };
  }
  console.log(JSON.stringify({ general, summ }));
}, 21_600_000);
