// Print V, step 2 of the plan (5.0, 5.3): fit on the V1 windows, write predictions for the V2 windows. RUN ONLY AFTER
// the V1 windows are measured (and the V2 windows are NOT looked at): the output is committed before V2 is measured.
//
// Input  MEASURED=<json>: {"raw": true, "readings": {"<window id>": [r, g, b], ...}} linear RAW readings of the V1
//        windows and of the reference windows of piece V1 (pins F:pinLow|pinMid:<k>, bare halves T:bareK|bareW:<u>) as
//        windows.json defines them. The V2 windows are not needed and are never read.
//        SYNTH=1 instead: truth = the shipped model with deposit and rLoop set (SYNTH_D, SYNTH_RLOOP), synthetic
//        readings for V1 only (pipeline self-test; says nothing about the physics).
// Env    VARIANTS (default P0r,G0,G1,G2), PHOTONS_FIT (default 20000), PHOTONS_FINAL (default 400000), OUT, APP_COMMIT.
// Variants (plan 5.3), all fitted on V1 only: base optics of C, Y, W refined with K frozen (fitV2Sync, raw photos);
//   P0r  patch on, no deposit, no R
//   G0   patch off (dark role cleared), no deposit, no R
//   G1   G0 + shared deposit `d` (mm per head visit, the model's `deposit`)
//   G2   G1 + rLoop (rLayer stays 0 in V: one layer height, plan 5.2)
// The general terms use the documented parameter keys 'deposit', 'rLayer', 'rLoop' (ModelV2 fields on main, commit
// 52353f1). TODO: when the fit engine of the other implementer fits them (FitV2Result.params['deposit'] and ['rLoop']),
// use those values in `generalTerms` instead of the grid search below and drop `gridTerms`. Until then the terms are
// fitted by coordinate search on the V1 windows with the optics frozen, on the pair footing, common random numbers.
// Selection (pre-registered, V1 only): leave-one-unit-out over the four V1 units refits the general terms on three and
// scores the fourth; G2 is chosen over G1 only if its CV median dE00 is lower by at least 0.3 (the photon noise floor
// of plan 5.3), else G1; the chosen one is the "general model" of plan 5.4. P0r is always written beside it.
// Run: npx vitest run -c sims/vitest.sims.config.ts sims/black_v_fit_predict.sim.ts --silent=false
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { deltaE00, type RGB } from '../src/lib/color';
import { fitV2Sync } from '../src/lib/calibration/fitv2/run';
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
import {
  PHOTON_SEEDS,
  predictUnique,
  safeLab,
  shippedV2,
  summary,
} from './plateALib';
import { predictWindows } from './blackVLib';

const env = process.env;
const PHOTONS_FIT = Number(env.PHOTONS_FIT ?? 20000);
const PHOTONS_FINAL = Number(env.PHOTONS_FINAL ?? 400000);
const VARIANTS = (env.VARIANTS ?? 'P0r,G0,G1,G2').split(',');
const SELECT_MARGIN = 0.3;

type Readings = Record<string, RGB>;
const solo = (slot: number) => ({ comps: [slot - 1], ratios: [1] });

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

/** Pair-footing dE00 of every V1 observation under a model (the scorer of plateALib). */
function scoreV1(
  m: ModelV2,
  obs: ObservationV2[],
  photons: number,
): { id: string; unit: number; dE00: number }[] {
  const items = obs.flatMap((o) => [o, ...(o.ref ? [o.ref.k, o.ref.w] : [])]);
  const { map } = predictUnique(
    m,
    items.map((i) => ({ recipe: i.recipe, geometry: i.geometry })),
    photons,
    [PHOTON_SEEDS[0]],
  );
  const get = (i: { recipe: unknown; geometry: unknown }) =>
    map.get(JSON.stringify([i.recipe, i.geometry]))!.value;
  return obs.map((o) => {
    const S = get(o),
      K = get(o.ref!.k),
      W = get(o.ref!.w);
    const v = [0, 1, 2].map((c) => {
      const q =
        (o.raw[c] - o.ref!.k.raw[c]) / (o.ref!.w.raw[c] - o.ref!.k.raw[c]);
      return K[c] + q * (W[c] - K[c]);
    }) as RGB;
    return { id: o.id, unit: o.unit!, dE00: deltaE00(safeLab(S), safeLab(v)) };
  });
}
const cost = (r: { dE00: number }[]) => r.reduce((s, x) => s + x.dE00 ** 2, 0);

type Terms = { deposit: number; rLoop: number };
const withTerms = (m: ModelV2, t: Terms): ModelV2 => ({
  ...m,
  ...(t.deposit ? { deposit: t.deposit } : {}),
  ...(t.rLoop ? { rLoop: t.rLoop, loopWidth: 0.42 } : {}),
});

/** Golden-section minimum of f on [a, b] after a coarse grid. */
function search1(
  f: (x: number) => number,
  a: number,
  b: number,
  n = 6,
): number {
  const xs = Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  const fs = xs.map(f);
  const i = fs.indexOf(Math.min(...fs));
  let lo = xs[Math.max(0, i - 1)],
    hi = xs[Math.min(n, i + 1)];
  const phi = (Math.sqrt(5) - 1) / 2;
  let c = hi - phi * (hi - lo),
    d = lo + phi * (hi - lo);
  let fc = f(c),
    fd = f(d);
  for (let it = 0; it < 5; it++) {
    if (fc < fd) {
      hi = d;
      d = c;
      fd = fc;
      c = hi - phi * (hi - lo);
      fc = f(c);
    } else {
      lo = c;
      c = d;
      fc = fd;
      d = lo + phi * (hi - lo);
      fd = f(d);
    }
  }
  return (lo + hi) / 2;
}

/** TODO (other implementer's fit wiring): replace by the fitted 'deposit' and 'rLoop' of FitV2Result.params. */
function gridTerms(
  m0: ModelV2,
  obs: ObservationV2[],
  free: { deposit: boolean; rLoop: boolean },
): Terms {
  const t: Terms = { deposit: 0, rLoop: 0 };
  const J = (x: Terms) => cost(scoreV1(withTerms(m0, x), obs, PHOTONS_FIT));
  for (let round = 0; round < (free.rLoop ? 3 : 1); round++) {
    if (free.deposit)
      t.deposit = search1((d) => J({ ...t, deposit: d }), 0, 0.03);
    if (free.rLoop) t.rLoop = search1((r) => J({ ...t, rLoop: r }), 0, 0.5);
  }
  return t;
}

const FREE: Record<string, { deposit: boolean; rLoop: boolean }> = {
  P0r: { deposit: false, rLoop: false },
  G0: { deposit: false, rLoop: false },
  G1: { deposit: true, rLoop: false },
  G2: { deposit: true, rLoop: true },
};

/** Base optics of C, Y, W refined on V1 (K frozen), patch on or off. */
function fitOptics(obs: ObservationV2[], patch: boolean): ModelV2 {
  const m0: ModelV2 = patch ? shippedV2() : { ...shippedV2(), dark: [] };
  const r = fitV2Sync(m0, obs, {
    blackModel: 'patch',
    free: [0, 2, 4],
    interior: 'cavity',
    raw: { F: true, T: true },
    photons: PHOTONS_FIT,
  });
  return { ...r.model, ...(patch ? {} : { dark: [] }) };
}

it('fit on V1, predict V2', () => {
  const plan = planBlackV();
  const rd = loadReadings(plan);
  const obs = v1Observations(plan, rd);
  if (!obs.length)
    throw new Error('no V1 observations: check the MEASURED ids');
  const units = [...new Set(obs.map((o) => o.unit!))];
  const out: Record<string, unknown> = {};
  const fitted: Record<
    string,
    { model: ModelV2; terms: Terms; v1: ReturnType<typeof scoreV1> }
  > = {};
  const optics = {
    patch: fitOptics(obs, true),
    nopatch: fitOptics(obs, false),
  };
  for (const v of VARIANTS) {
    const base = v === 'P0r' ? optics.patch : optics.nopatch;
    const terms = gridTerms(base, obs, FREE[v]);
    const model = withTerms(base, terms);
    fitted[v] = { model, terms, v1: scoreV1(model, obs, PHOTONS_FIT) };
  }
  // pre-registered selection of the general model: leave-one-unit-out CV of G1 and G2 on V1
  const cv: Record<string, number> = {};
  for (const v of ['G1', 'G2'].filter((x) => VARIANTS.includes(x))) {
    const held: number[] = [];
    for (const u of units) {
      const train = obs.filter((o) => o.unit !== u);
      const t = gridTerms(optics.nopatch, train, FREE[v]);
      const test = obs.filter((o) => o.unit === u);
      held.push(
        ...scoreV1(withTerms(optics.nopatch, t), test, PHOTONS_FIT).map(
          (x) => x.dE00,
        ),
      );
    }
    cv[v] = summary(held).median;
  }
  const general =
    VARIANTS.includes('G2') &&
    cv.G2 !== undefined &&
    cv.G1 !== undefined &&
    cv.G2 <= cv.G1 - SELECT_MARGIN
      ? 'G2'
      : VARIANTS.includes('G1')
        ? 'G1'
        : VARIANTS.find((x) => x !== 'P0r')!;
  const sh = (c: string) => execSync(c).toString().trim();
  const dir = env.OUT ?? 'scratch_tmp';
  mkdirSync(dir, { recursive: true });
  // predictions for every V2 window, per variant (V2 windows are only predicted here, never read from the photos)
  const v2 = blackVWindows(plan).filter((w) => w.piece === 1);
  for (const v of VARIANTS) {
    const { rows, refs } = predictWindows(
      fitted[v].model,
      plan,
      PHOTONS_FINAL,
      { windows: v2 },
    );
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
        terms: fitted[v].terms,
        v1Median: summary(fitted[v].v1.map((x) => x.dE00)).median,
        v1P90: summary(fitted[v].v1.map((x) => x.dE00)).p90,
        cvMedianLeaveOneUnitOut: cv,
        selectMargin: SELECT_MARGIN,
        filaments: fitted[v].model.filaments,
      },
      observations: rows,
      references: refs,
    };
    writeFileSync(
      join(dir, `predictions-${v}.json`),
      JSON.stringify(r, null, 1),
    );
    out[v] = { terms: fitted[v].terms, v1Median: r.meta.v1Median };
  }
  console.log(JSON.stringify({ general, cv, out }));
  void solo;
}, 21_600_000);
