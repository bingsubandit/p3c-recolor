// Synthetic banded-plate readings from known optics (fit tests and sims of calibration/bandedV2.ts). A truth ModelV2
// predicts every nub, its K band and its W band with the same deterministic solvers the fit uses; a photo gain,
// offset, sheen, a per-nub light factor and noise make the raw readings, and the per-nub black/white normalisation of
// measure.ts (normalizeLin 'kw') turns them into the MeasuredNub list the dialog hands to the fit.
import type { RGB } from '../../src/lib/color';
import { WHITE_LEVEL } from '../../src/lib/filaments';
import {
  BAND_Z,
  STAT_REL,
  detPredict,
  nubGeometry,
} from '../../src/lib/calibration/bandedV2';
import {
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
  normalizeLin,
  type MeasuredNub,
} from '../../src/lib/calibration/measure';
import type { CalPlan } from '../../src/lib/calibration/print';
import { cloneModelV2 } from '../../src/lib/lightmodel/v2/model';
import type { ModelV2, RecipeRef } from '../../src/lib/lightmodel/v2/types';

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const gauss = (r: () => number): number =>
  Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/** A truth drawn around a prior model: log mu_t and logit albedo spread by sdMut and sdAlb, ri 0.6 +- 0.04. */
export function drawTruthAround(
  prior: ModelV2,
  seed: number,
  sdMut = 0.3,
  sdAlb = 0.5,
): ModelV2 {
  const r = rng(seed);
  const m = cloneModelV2(prior);
  m.filaments.forEach((f) => {
    for (let c = 0; c < 3; c++) {
      f.mut[c] *= Math.exp(sdMut * gauss(r));
      const a = Math.min(Math.max(f.alb[c], 1e-3), 1 - 1e-3);
      const u = Math.log(a / (1 - a)) + sdAlb * gauss(r);
      f.alb[c] = 1 / (1 + Math.exp(-u));
    }
  });
  m.ri = Math.min(0.8, Math.max(0.3, prior.ri + 0.04 * gauss(r)));
  return m;
}

/** Shift the logit albedo of the white filament until its bare wall reads WHITE_LEVEL (the fit's absolute-level anchor). */
export function anchorWhiteDet(truth: ModelV2, white: number): ModelV2 {
  const m = cloneModelV2(truth);
  const recipe: RecipeRef = { comps: [white], ratios: [1] };
  const geom = nubGeometry(m, recipe);
  const base = truth.filaments[white].alb;
  const at = (d: number) => {
    m.filaments[white].alb = base.map((a) => {
      const u = Math.log(a / (1 - a)) + d;
      return 1 / (1 + Math.exp(-u));
    }) as RGB;
    const v = detPredict(m, recipe, geom);
    return (v[0] + v[1] + v[2]) / 3 - WHITE_LEVEL;
  };
  let lo = -4,
    hi = 4;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) < 0) lo = mid;
    else hi = mid;
  }
  at((lo + hi) / 2);
  return m;
}

export interface SynthOpts {
  seed?: number;
  /** relative noise on every raw reading (default STAT_REL, the sd the windows are given) */
  noise?: number;
  /** nubs to leave out (plan indices) */
  skip?: number[];
}

/**
 * Measured nubs of a plan from a truth model: raw readings of the colour patch and of the nub's own K and W bands
 * (every reference nub too), seen through one photo per row with a light field that falls off toward the row ends and
 * with height, a gain, a black offset (flare) and no sheen (flat-on faces), plus noise at the stated sigma on every reading. `lin` is the
 * per-nub black/white normalisation of measure.ts, kept for the v1 consumers.
 */
export function synthBanded(
  plan: CalPlan,
  truth: ModelV2,
  opts: SynthOpts = {},
): MeasuredNub[] {
  const r = rng(opts.seed ?? 1);
  const noise = opts.noise ?? STAT_REL;
  const kSlot = plan.nubs[plan.refs[0].black!].recipe.slots[0] - 1;
  const wSlot = plan.nubs[plan.refs[0].white!].recipe.slots[0] - 1;
  const at = (recipe: RecipeRef): RGB =>
    detPredict(truth, recipe, nubGeometry(truth, recipe));
  const RK = at({ comps: [kSlot], ratios: [1] });
  const RW = at({ comps: [wSlot], ratios: [1] });
  const gain: RGB = [1.1, 1.0, 0.92];
  const offset: RGB = [0.004, 0.003, 0.004];
  const sheen = 0;
  const out: MeasuredNub[] = [];
  for (const n of plan.nubs) {
    if (opts.skip?.includes(n.index)) continue;
    const len = plan.rowLens[n.row] ?? 1;
    const u = len > 1 ? (2 * n.col) / (len - 1) - 1 : 0;
    // light field of the row: F(u, z)
    const F = (z: number) => 1 + 0.12 * u - 0.05 * u * u + 0.02 * (z - 5);
    const read = (R: RGB, z: number): RGB =>
      R.map(
        (v, c) =>
          (F(z) * gain[c] * (v + sheen) + offset[c]) * (1 + noise * gauss(r)),
      ) as RGB;
    const rx = read(
      at({ comps: n.recipe.slots.map((s) => s - 1), ratios: n.recipe.ratios }),
      BAND_Z.colour,
    );
    if (n.role === 'ref') {
      out.push({ index: n.index, raw: rx, lin: rx, norm: 'kw' });
      continue;
    }
    const rk = read(RK, BAND_Z.k);
    const rw = read(RW, BAND_Z.w);
    out.push({
      index: n.index,
      raw: rx,
      lin: normalizeLin(rx, 'kw', {
        white: rw,
        black: rk,
        whiteBase: DEFAULT_WHITE_BASE,
        blackBase: DEFAULT_BLACK_BASE,
      }),
      norm: 'kw',
      whiteBase: DEFAULT_WHITE_BASE,
      blackBase: DEFAULT_BLACK_BASE,
      perNub: true,
      bands: { k: rk, w: rw },
    });
  }
  return out;
}

export interface Recovery {
  /** per filament and channel: log(mut fit / mut truth) */
  logMutErr: number[];
  /** per filament and channel: alb fit - alb truth */
  albErr: number[];
  /** sd of logMutErr about zero (root mean square) and about its mean */
  rmsLogMut: number;
  sdLogMut: number;
  rmsAlb: number;
  maxAbsLogMut: number;
  maxAbsAlb: number;
  medianAbsLogMut: number;
  medianAbsAlb: number;
}

const rms = (v: number[]) =>
  Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length);
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/** Recovery of the optics of the `free` filaments against the truth. */
export function recovery(
  fit: ModelV2,
  truth: ModelV2,
  free: number[],
): Recovery {
  const logMutErr: number[] = [];
  const albErr: number[] = [];
  for (const f of free)
    for (let c = 0; c < 3; c++) {
      logMutErr.push(
        Math.log(fit.filaments[f].mut[c] / truth.filaments[f].mut[c]),
      );
      albErr.push(fit.filaments[f].alb[c] - truth.filaments[f].alb[c]);
    }
  const mean = logMutErr.reduce((s, x) => s + x, 0) / logMutErr.length;
  return {
    logMutErr,
    albErr,
    rmsLogMut: rms(logMutErr),
    sdLogMut: rms(logMutErr.map((x) => x - mean)),
    rmsAlb: rms(albErr),
    maxAbsLogMut: Math.max(...logMutErr.map(Math.abs)),
    maxAbsAlb: Math.max(...albErr.map(Math.abs)),
    medianAbsLogMut: median(logMutErr.map(Math.abs)),
    medianAbsAlb: median(albErr.map(Math.abs)),
  };
}

export interface ZScores {
  /** (estimate - truth) / posterior sd, per filament and channel, natural units */
  mut: number[];
  alb: number[];
  /** [filament, channel, z] of the largest |z| of each kind */
  worstMut: [number, number, number];
  worstAlb: [number, number, number];
}

/** Laplace z-scores of the fitted optics against the truth (posteriorSd of the fit result). */
export function zScores(
  fit: ModelV2,
  sd: Record<string, number>,
  truth: ModelV2,
  free: number[],
): ZScores {
  const mut: number[] = [];
  const alb: number[] = [];
  let wm: [number, number, number] = [0, 0, 0];
  let wa: [number, number, number] = [0, 0, 0];
  for (const f of free)
    for (let c = 0; c < 3; c++) {
      const zm =
        (fit.filaments[f].mut[c] - truth.filaments[f].mut[c]) /
        sd[`mut:${f}:${c}`];
      const za =
        (fit.filaments[f].alb[c] - truth.filaments[f].alb[c]) /
        sd[`alb:${f}:${c}`];
      mut.push(zm);
      alb.push(za);
      if (Math.abs(zm) > Math.abs(wm[2])) wm = [f, c, zm];
      if (Math.abs(za) > Math.abs(wa[2])) wa = [f, c, za];
    }
  return { mut, alb, worstMut: wm, worstAlb: wa };
}
