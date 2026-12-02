import type { RGB } from '../color';
import { Rng, reflectSlope } from './mc';

/** Filament order everywhere: 0=C, 1=M, 2=Y, 3=K, 4=W (recipes.json slots are these + 1). */
export interface FilamentOptics {
  mut: RGB;
  alb: RGB;
}
export interface Model {
  filaments: FilamentOptics[];
  rback: number;
  ri: number;
  /** layer height mm */
  layer: number;
  /** wall depth mm */
  depth: number;
  /** measured pure-filament colors (linear, white-normalised); used as default inversion targets */
  measuredBase?: RGB[];
}

export const ANGLES_DEG = [90, 60, 30, 10];
const BLACK = 3;
const WHITE = 4;
const BOOST = 3.0;
const FLOOR = 0.05;

export interface ModelJson {
  mut: number[][];
  albedo: number[][];
  rback: number;
  ri: number;
  layer: number;
  depth: number;
  measuredBase?: number[][];
}

export function modelFromJson(j: ModelJson): Model {
  return {
    filaments: j.mut.map((m, i) => ({
      mut: [m[0], m[1], m[2]],
      alb: [j.albedo[i][0], j.albedo[i][1], j.albedo[i][2]],
    })),
    rback: j.rback,
    ri: j.ri,
    layer: j.layer,
    depth: j.depth,
    measuredBase: j.measuredBase?.map((b) => [b[0], b[1], b[2]] as RGB),
  };
}

export function cloneModel(m: Model): Model {
  return {
    ...m,
    filaments: m.filaments.map((f) => ({
      mut: [...f.mut] as RGB,
      alb: [...f.alb] as RGB,
    })),
    measuredBase: m.measuredBase?.map((b) => [...b] as RGB),
  };
}

/** black_patch.py: black mixed with any non-white filament is boosted. */
export function effectiveRatios(
  comps: readonly number[],
  ratios: readonly number[],
): number[] {
  const i = comps.indexOf(BLACK);
  if (i < 0) return [...ratios];
  const k = ratios[i];
  if (k <= 0) return [...ratios];
  if (comps.every((c) => c === BLACK || c === WHITE)) return [...ratios];
  const kEff = Math.min(1, Math.max(k, FLOOR) * BOOST);
  const rest = 1 - k;
  const out = ratios.map((r) => (rest > 0 ? (r * (1 - kEff)) / rest : 0));
  out[i] = kEff;
  return out;
}

/** photofit_cone.stack(): ascending slot at the bottom, zend = cumulative ratio * layer. */
export function stack(
  comps: readonly number[],
  ratios: readonly number[],
  layer: number,
) {
  const o = comps.map((_, i) => i).sort((a, b) => comps[a] - comps[b]);
  const fil = o.map((i) => comps[i]);
  const zend: number[] = [];
  let acc = 0;
  for (const i of o) {
    acc += ratios[i] * layer;
    zend.push(acc);
  }
  return { fil, zend };
}

export function channelArrays(model: Model, ch: number) {
  const n = model.filaments.length;
  const mut = new Float64Array(n);
  const alb = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    mut[i] = model.filaments[i].mut[ch];
    alb[i] = model.filaments[i].alb[ch];
  }
  return { mut, alb };
}

/** Predict linear RGB for one recipe at one angle. Seed is per call; channel c uses seed+c. */
export function predict(
  model: Model,
  slots: readonly number[],
  ratios: readonly number[],
  angle: number,
  photons: number,
  seed = 7,
  patch = true,
): RGB {
  const er = patch ? effectiveRatios(slots, ratios) : ratios;
  const { fil, zend } = stack(slots, er, model.layer);
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const { mut, alb } = channelArrays(model, c);
    out[c] = predictChannel(
      model,
      fil,
      zend,
      c,
      mut,
      alb,
      angle,
      photons,
      seed + c,
    );
  }
  return out;
}

/** One channel of a stacked recipe (used by fitting with cached arrays). */
export function predictChannel(
  model: Model,
  fil: number[],
  zend: number[],
  _ch: number,
  mut: Float64Array,
  alb: Float64Array,
  angle: number,
  photons: number,
  seed: number,
): number {
  return reflectSlope(
    fil,
    zend,
    model.layer,
    model.depth,
    -1,
    mut,
    alb,
    model.rback,
    photons,
    new Rng(seed),
    model.ri,
    angle,
  );
}

/**
 * Per-channel bisection on albedo (photofit_cone.invert) so a pure-filament wall at 90 deg
 * matches measuredLin. Uses that filament's mut from the model; returns the new albedo.
 */
export function invertAlbedo(
  model: Model,
  filamentIndex: number,
  measuredLin: readonly number[],
  photons: number,
  seed = 5,
  iters = 22,
): RGB {
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++)
    out[c] = invertChannel(
      model,
      filamentIndex,
      c,
      measuredLin[c],
      photons,
      seed + c,
      iters,
    );
  return out;
}

export function invertChannel(
  model: Model,
  fi: number,
  ch: number,
  target: number,
  photons: number,
  seed: number,
  iters = 22,
  /** optional warm start: albedo near the answer; narrows the bisection bracket (verified, falls back if wrong) */
  guess?: number,
): number {
  const mut = new Float64Array(model.filaments.length);
  const alb = new Float64Array(model.filaments.length);
  mut[fi] = model.filaments[fi].mut[ch];
  const fil = [fi];
  const zend = [model.layer];
  const rng = new Rng(0);
  const sim = (a: number) => {
    alb[fi] = a;
    rng.reseed(seed);
    return reflectSlope(
      fil,
      zend,
      model.layer,
      model.depth,
      -1,
      mut,
      alb,
      model.rback,
      photons,
      rng,
      model.ri,
      90,
    );
  };
  let lo = 0;
  let hi = 0.99999;
  let n = iters;
  if (guess !== undefined && guess > 0 && guess < 0.99999) {
    const u = 1 - guess;
    const a = Math.max(0, 1 - 3 * u);
    const b = Math.min(0.99999, 1 - u / 3);
    if (sim(a) < target && sim(b) >= target) {
      lo = a;
      hi = b;
      n = Math.min(iters, 9);
    }
  }
  for (let it = 0; it < n; it++) {
    const mid = lo > 0 ? 1 - Math.sqrt((1 - lo) * (1 - hi)) : (lo + hi) / 2;
    if (sim(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface Recipe {
  /** 1-based slots, as in recipes.json */
  c: number[];
  r: number[];
  lin?: number[][];
}

/** Recipe enumeration identical to bake_cone.py (0-based component indices). */
export function enumerateRecipes(
  nFil = 5,
  step = 20,
): { comps: number[]; ratios: number[] }[] {
  const out: { comps: number[]; ratios: number[] }[] = [];
  for (let i = 0; i < nFil; i++) out.push({ comps: [i], ratios: [1.0] });
  for (let a = 0; a < nFil; a++)
    for (let b = a + 1; b < nFil; b++)
      for (let p = 1; p < step; p++)
        out.push({ comps: [a, b], ratios: [p / step, 1 - p / step] });
  for (let a = 0; a < nFil; a++)
    for (let b = a + 1; b < nFil; b++)
      for (let c = b + 1; c < nFil; c++)
        for (let p = 1; p < step - 1; p++)
          for (let q = 1; q < step - p; q++)
            out.push({
              comps: [a, b, c],
              ratios: [p / step, q / step, (step - p - q) / step],
            });
  return out;
}
